import { loadPublicRelease } from './lib/load-public-release.mjs'
import { storyPassages } from './lib/story-passages.mjs'

if (!process.argv[2]) throw new Error('Pass a private output path outside the published site')
console.log(storyPassages(loadPublicRelease(process.cwd()), process.argv[2]))
