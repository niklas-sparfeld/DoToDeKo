// German text shared by dynamic messages, repeated labels and authored content.
// Key families live in separate dictionaries and are merged once here.
import common from './de/common.js'
import commands from './de/commands.js'
import notices from './de/notices.js'
import content from './de/content.js'

const de = {}
for (const dictionary of [common, commands, notices, content]) {
  for (const [key, value] of Object.entries(dictionary)) {
    if (Object.hasOwn(de, key)) throw new Error(`Duplicate German translation key: ${key}`)
    de[key] = value
  }
}
export default de
