/**
 * 서울시 안전상비의약품 판매업소 인허가 정보 OA-16483의 공개 CSV로 매장 좌표를 갱신합니다.
 * https://data.seoul.go.kr/dataList/OA-16483/S/1/datasetView.do
 * 사용법은 docs/local-recovery.md를 참고하세요. 원본 전화번호와 세부 주소는 내보내지 않습니다.
 */
import { execFileSync } from 'node:child_process';
import proj4 from 'proj4';

const [file, date] = process.argv.slice(2);
if (!file || !/^\d{4}-\d\d-\d\d$/.test(date))
  throw new Error('CSV 경로와 기준일(YYYY-MM-DD)을 입력하세요.');
// CP949와 따옴표가 있는 CSV는 Python 표준 라이브러리로 읽습니다.
const select = String.raw`
import csv, json, re, sys
with open(sys.argv[1], encoding='cp949', newline='') as f:
 for r in csv.DictReader(f):
  if r['영업상태코드'] != '01': continue
  name = re.sub(r'\s+', '', r['사업장명']).upper()
  match = re.fullmatch(r'(?:씨유(?:\(CU\))?|CU(?:\(씨유\))?)([가-힣A-Z0-9&]{2,26}점)', name)
  address = re.match(r'^서울특별시 ([가-힣]+구 \S+ (?:[0-9]+(?:-[0-9]+)?))(?=[,\s(]|$)',r['도로명주소'])
  x, y = r['좌표정보(X)'].strip(), r['좌표정보(Y)'].strip()
  if match and address and x and y:
   print(json.dumps([match[1], address[1], float(x), float(y)]))
`;
const lines = execFileSync('python3', ['-c', select, file], { encoding: 'utf8' }).trim();
const tm =
  '+proj=tmerc +lat_0=38 +lon_0=127.002890277778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +towgs84=-145.907,505.034,685.756,-1.162,2.347,1.592,6.342 +units=m +no_defs';
const sites = new Map();
for (const line of lines.split('\n')) {
  const [name, address, x, y] = JSON.parse(line);
  const [lon, lat] = proj4(tm, 'EPSG:4326', [x, y]);
  if (!(lat > 37.4 && lat < 37.72 && lon > 126.75 && lon < 127.2)) continue;
  const entry = JSON.stringify([name, address, +lat.toFixed(5), +lon.toFixed(5)]);
  const key = name + '|' + address;
  // 같은 점포와 주소에 좌표가 둘 이상이면 제외합니다.
  sites.set(key, sites.has(key) && sites.get(key) !== entry ? null : entry);
}
const rows = Array.from(sites.values()).filter(Boolean).sort();
if (!rows.length) throw new Error('점포명, 건물 주소와 좌표가 일치하는 매장을 확인하세요.');
process.stdout.write(
  `{\n  "date": "${date}",\n  "stores": [\n    ${rows.join(',\n    ')}\n  ]\n}\n`,
);
