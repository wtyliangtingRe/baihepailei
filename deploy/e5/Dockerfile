FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
WORKDIR /service
ENV OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt ./
RUN --mount=type=bind,source=wheels,target=/wheels python -m pip install --no-cache-dir --disable-pip-version-check --no-compile --no-deps --require-hashes --no-index --find-links=/wheels -r requirements.txt
COPY encoder.py service.py build_index.py ./
USER 10001:10001
HEALTHCHECK --interval=20s --timeout=4s --start-period=12s --retries=3 CMD ["python","-c","from urllib.request import urlopen; urlopen('http://127.0.0.1:8765/health',timeout=2).read()"]
CMD ["python", "service.py"]
