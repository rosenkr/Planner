import assert from 'node:assert/strict'
import test from 'node:test'
import { words } from './words.ts'

test('the recovery vocabulary contains exactly 1,024 distinct lowercase English words', () => {
  assert.equal(words.length, 1024)
  assert.equal(new Set(words).size, 1024)
  assert.ok(words.every(word => /^[a-z]+$/.test(word)))
})
