import test from 'node:test';
import assert from 'node:assert/strict';
import { slowniePL, slownieEN } from '../src/utils/pdfGenerator.js';

test('amount in words covers millions, billions and trillions; grosze never reach 100', () => {
  assert.equal(slowniePL(1.999), 'dwa PLN zero gr');
  assert.match(slowniePL(1250000000), /^miliard dwiescie piecdziesiat milionow PLN/);
  assert.match(slowniePL(3400000000000), /^trzy biliony czterysta miliardow PLN/);
  assert.match(slownieEN(4524949.5), /^four million five hundred twenty-four thousand nine hundred forty-nine PLN 50\/100$/);
  assert.match(slownieEN(1250000000), /^one billion two hundred fifty million PLN/);
  assert.match(slownieEN(3400000000000), /^three trillion four hundred billion PLN/);
});
