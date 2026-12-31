# 「凭印象找作品」的本机语义检索

网站仍可独立运行。只在站点启用 BAIHEPAILEI_E5_ENABLED=1 时，请求才会送往专用网络里的 e5 服务。该服务不发布端口，没有外部网络，不加载用户上传的数据，也不记录查询内容。名称搜索、补充评级、广告和离线版均不依赖它。

## 构建

在仓库根目录运行。示例使用 Linux x86-64 和 Python 3.12。路径 MODEL、INDEX 和 BUILD 必须是容器可访问的绝对路径，位于仓库和任何静态文件目录之外。每次生成使用一个新的 INDEX 目录。示例命令使用已设置的这三个变量。

```sh
set -eu
mkdir -p "$MODEL" "$INDEX" "$BUILD" deploy/e5/wheels
export E5_IMAGE=baihepailei-e5:$(git rev-parse --short=12 HEAD)
rev=761b726dd34fb83930e26aab4e9ac3899aa1fa78
for path in onnx/model_int8.onnx sentencepiece.bpe.model; do
  curl -fLsS --retry 2 "https://huggingface.co/Xenova/multilingual-e5-small/resolve/$rev/$path" -o "$MODEL/${path##*/}"
done
docker run --rm -v "$PWD/deploy/e5:/build" -w /build python:3.12-slim-bookworm python -m pip download --no-deps --only-binary=:all: --require-hashes -d wheels -r requirements.txt
docker build -t "$E5_IMAGE" deploy/e5
node scripts/export-story-passages.mjs "$BUILD/passages.jsonl"
docker run --rm --network none --cpus=1 --memory=448m --memory-swap=448m \
  --user "$(id -u):$(id -g)" -v "$MODEL:/model:ro" -v "$BUILD:/build:ro" -v "$INDEX:/out" \
  "$E5_IMAGE" python build_index.py /build/passages.jsonl /model /out
```

权重、分词器和依赖按 SHA-256 校验。生成器每次只读 512 部，按长度分批，按原顺序写回。每部作品用一个归一化的 384 维 float32 向量，固定 1,536 字节。模型使用 INT8 权重，向量保留 float32 精度。语料按本站作品 ID 汇集同版本线索、主题、已有简介、评级说明、角色及名称。材料缺失时仍建立名称向量。查询和作品使用各自的 E5 前缀、有效 token 均值池化及归一化。

## 逐批更新向量

上一版有完整的 `index.json`、`vectors.f32` 和发布时的语料导出时，可以只编码有改动的作品。把旧语料放在 `$BUILD/previous.jsonl.gz`，把旧索引目录设为 `$PREVIOUS`，将本次导出的文件放在 `$BUILD/passages.jsonl`。`INDEX` 必须换成空目录。生成器接受未压缩的 JSONL 和 gzip 压缩文件。

```sh
docker run --rm --network none --cpus=1 --memory=448m --memory-swap=448m \
  --user "$(id -u):$(id -g)" -v "$MODEL:/model:ro" -v "$BUILD:/build:ro" \
  -v "$PREVIOUS:/previous:ro" -v "$INDEX:/out" "$E5_IMAGE" \
  python build_index.py /build/passages.jsonl /model /out \
    --previous /previous --previous-corpus /build/previous.jsonl.gz
```

复用前校验模型版本、矩阵尺寸和文件摘要、上一版语料摘要、顺序以及每条记录的 ID 和资料标记。只复用 ID 与整行字节完全相同的向量，新增和修改的行重新编码，删除的行不会保留。输出检查每个向量的长度和归一化，并记录 `reused`。旧资料不全或模型变更时按上节全量生成。上线前对照网页构建时的 `story-corpus.json` 和新索引中的 `digest`，保留上一版网页与索引以供回退。

## 接入与回退

```sh
export E5_MODEL_DIR="$MODEL" E5_INDEX_DIR="$INDEX"
docker compose -f docker-compose.yml -f deploy/e5/compose.yml up -d --no-build --wait e5
docker compose -f docker-compose.yml -f deploy/e5/compose.yml up -d --build web
docker compose -f docker-compose.yml -f deploy/e5/compose.yml exec -T e5 python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8765/health').read())"
```

生产使用现有站点 compose 文件时，保留原 web 和 Caddy 的部署参数，将此处的网络、服务和启用开关合并进去。先确认旧版回退镜像可用。检查 e5 健康页的 digest 是否与 web 镜像中的 /app/data/public-release/search/story-corpus.json 一致。对外仅开放原站点。模型、索引要对容器内 UID 10001 只读可见。旧索引保留到验证通过。仅更新评级、名称等语料时也会改变摘要，需要重新生成索引。切勿只改摘要或复用旧向量顺序。

每次查询只返回一组按发布顺序排列的分数。网站先验证摘要、长度及有限数值，再按站内作品、媒介、评级和来源等条件选出结果。端到端请求上限 800 毫秒。超过 3 个在途请求的额外查询直接使用原检索，服务异常后暂停调用 5 秒。紧急回退可停止 e5，再撤下 web 的启用开关。名称与剧情文字检索始终能独立工作。

构建网页后执行 `node --test tests/story-semantic.test.mjs`、`pnpm validate:search` 和 `pnpm smoke:public`。运行 `node scripts/benchmark-story-search.mjs http://127.0.0.1:3000` 对比当前快照原检索和指定站点。30 条固定查询用于回归检查，命中率不代表访客的总体成功率。
