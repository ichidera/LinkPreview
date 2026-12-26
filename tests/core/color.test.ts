import assert from 'node:assert/strict';
import test from 'node:test';
import { placeholderLetterFor, safeCssColor } from '../../src/core/color.js';

test('safeCssColor accepts compact hex, named and functional colour values', () => {
  for (const value of [
    '#fff',
    '#FFF',
    '#1234',
    '#1d4ed8',
    '#1d4ed8ff',
    'red',
    'RebeccaPurple',
    'rgb(255, 0, 0)',
    'rgba(0, 0, 0, .5)',
    'hsl(210 50% 40%)',
    'hsla(210, 50%, 40%, 0.5)',
    'hwb(210 10% 20%)',
    'lab(50% 40 59.5)',
    'lch(52.2% 72.2 50)',
    'oklab(0.7 0.1 0.1)',
    'oklch(0.7 0.1 200)',
    'color(display-p3 1 0 0)',
    'rgb(255 0 0 / 50%)',
  ]) {
    assert.equal(safeCssColor(value), value, value);
  }
  assert.equal(safeCssColor('  #1d4ed8  '), '#1d4ed8');
  assert.equal(safeCssColor('red\n'), 'red');
});

test('safeCssColor rejects empty, malformed and injectable values', () => {
  for (const value of [
    null,
    undefined,
    '',
    '   ',
    '#12',
    '#123456789',
    '#ggg',
    'red blue',
    'r',
    'a'.repeat(25),
    'url(https://evil.test/x)',
    'expression(alert(1))',
    'var(--brand)',
    'linear-gradient(red, blue)',
    'rgb(1,2,3',
    'rgb(1,2,3);',
    'rgb(1,2,3);}',
    'red; background:url(x)',
    'red"',
    "red'",
    'red`',
    '<red>',
    'red\\',
    'rgb(1,2,{3})',
    'red\u0000',
    `#${'a'.repeat(61)}`,
  ]) {
    assert.equal(safeCssColor(value), null, JSON.stringify(value));
  }
  assert.equal(safeCssColor('a'.repeat(60)), null);
});

test('placeholderLetterFor picks the first letter or digit of the host', () => {
  assert.equal(placeholderLetterFor('example.com'), 'E');
  assert.equal(placeholderLetterFor('www.acme.com'), 'A');
  assert.equal(placeholderLetterFor('WWW.ZED.IO'), 'Z');
  assert.equal(placeholderLetterFor('123.example'), '1');
  assert.equal(placeholderLetterFor('127.0.0.1'), '1');
  assert.equal(placeholderLetterFor('www.'), '?');
  assert.equal(placeholderLetterFor('---'), '?');
  assert.equal(placeholderLetterFor(''), '?');
  assert.equal(placeholderLetterFor('.example'), 'E');
});
