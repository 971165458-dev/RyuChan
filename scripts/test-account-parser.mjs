import assert from 'node:assert/strict'
import { parseAccount } from '../src/lib/account-parser.js'

for (const n of [0, 1, 2, 5, 6, 7, 20, 125]) {
  const words = Array.from({ length: n }, (_, i) => '原文' + i)
  assert.equal(parseAccount(words.join('----')), words.join('\n'))
}
assert.equal(parseAccount(' 春天----蓝天|白云｜草地\t微风&#x9;阳光  海岸 '), ' 春天\n蓝天\n白云\n草地\n微风\n阳光\n海岸 ')
assert.equal(parseAccount('|山川||河流|'), '\n山川\n\n河流\n')
assert.equal(parseAccount(' 甲 乙\n丙-丁----<文字>----标题：备注 '), ' 甲 乙\n丙-丁\n<文字>\n标题：备注 ')
console.log('parser checks passed')
