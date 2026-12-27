/**
 * 서울시 담배소매업 인허가(OA-16144)에서 기존 OA-16483과 이름이나 건물이 겹치지 않는 좌표만 추가합니다.
 * 두 CSV를 build-cu-seoul.mjs로 먼저 변환합니다. 원문과 전화번호는 포함하지 않습니다.
 */
import { readFileSync } from 'node:fs';

const [primaryFile, supplementFile] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const normalize = (text) => text.replace(/\s+/g, '').toUpperCase();
const primary = read(primaryFile);
const extra = read(supplementFile);
const counts = (index) => {
  const totals = new Map();
  for (const entry of [...primary.stores, ...extra.stores]) {
    const key = normalize(entry[index]);
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  return totals;
};
const names = counts(0);
const buildings = counts(1);
const entries = extra.stores.filter(
  ([name, address]) => names.get(normalize(name)) === 1 && buildings.get(normalize(address)) === 1,
);
if (!/^\d{4}-\d\d-\d\d$/.test(extra.date) || !entries.length)
  throw new Error('추가 인허가 자료의 기준일과 지점명을 확인하세요.');
const rows = entries.map((entry) => JSON.stringify(entry)).sort();
process.stdout.write(
  `{\n  "date": "${extra.date}",\n  "stores": [\n    ${rows.join(',\n    ')}\n  ]\n}\n`,
);
