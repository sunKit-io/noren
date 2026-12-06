import assert from 'node:assert/strict'
import test from 'node:test'
import { enUSMessages } from '../src/i18n/en-US.ts'
import { zhCNMessages } from '../src/i18n/zh-CN.ts'
import { zhHKMessages } from '../src/i18n/zh-HK.ts'

for (const [locale, messages] of Object.entries({ 'zh-CN': zhCNMessages, 'zh-HK': zhHKMessages })) {
  test(`${locale} covers every English error code and help topic`, () => {
    assert.deepEqual(Object.keys(messages.errors).sort(), Object.keys(enUSMessages.errors).sort())
    assert.deepEqual(messages.help.faqs.map(topic => topic.id), enUSMessages.help.faqs.map(topic => topic.id))
  })
}
