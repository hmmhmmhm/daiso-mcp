import type { CliDeps } from '../types.js';
import { runApiCommand, type ParsedApiCommand } from './apiCommand.js';

function locationInput(parsed: ParsedApiCommand): string | null {
  const { options, positionals } = parsed;
  if (positionals.length > 1 || (positionals.length && options.location)) return '위치는 한 번만 입력하세요.';
  if (positionals[0]) options.location = positionals[0];
  if (options.location === 'true') return '위치명을 입력하세요.';
  if ((options.lat && options.latitude) || (options.lng && options.longitude)) return '좌표 옵션을 중복 입력하지 마세요.';
  const lat = options.lat ?? options.latitude;
  const lng = options.lng ?? options.longitude;
  const coordinates = [lat, lng];
  const katec = [options.x, options.y];
  const pairs = [coordinates, katec];
  if (pairs.some((pair) => pair.some((value) => value !== undefined) && pair.some((value) => value === undefined || !value.trim() || !Number.isFinite(Number(value))))) {
    return '좌표는 두 개의 숫자로 입력하세요.';
  }
  const modes = Number(Boolean(options.location?.trim())) + Number(lat !== undefined) + Number(options.x !== undefined);
  if (modes !== 1) return '위치명, 위도/경도 또는 KATEC x/y 중 하나를 입력하세요.';
  return null;
}

function stationInput(parsed: ParsedApiCommand): string | null {
  if (parsed.positionals.length > 1 || (parsed.positionals.length && parsed.options.stationId)) return '주유소 ID는 한 번만 입력하세요.';
  const id = parsed.positionals[0] ?? parsed.options.stationId;
  if (!id?.trim() || id === 'true') return '주유소 ID를 입력하세요.';
  parsed.options.stationId = id;
  return null;
}

function noPositional(parsed: ParsedApiCommand): string | null {
  return parsed.positionals.length ? '이 명령에는 위치 인자를 사용할 수 없습니다.' : null;
}

export async function handleOpinetAverage(options: string[], deps: CliDeps): Promise<number> {
  return await runApiCommand({ command: 'opinet-average', options, deps, path: '/api/opinet/average', configure: noPositional });
}
export async function handleOpinetLowest(options: string[], deps: CliDeps): Promise<number> {
  return await runApiCommand({ command: 'opinet-lowest', options, deps, path: '/api/opinet/lowest', configure: noPositional });
}
export async function handleOpinetAround(options: string[], deps: CliDeps): Promise<number> {
  return await runApiCommand({ command: 'opinet-around', options, deps, path: '/api/opinet/stations/around', configure: locationInput });
}
export async function handleOpinetStation(options: string[], deps: CliDeps): Promise<number> {
  return await runApiCommand({ command: 'opinet-station', options, deps, path: '/api/opinet/station', configure: stationInput });
}
