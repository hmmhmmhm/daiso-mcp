/**
 * OpenAPI YAML 변환 유틸리티
 */

/** YAML이 식별자와 날짜, 예약어를 다른 자료형으로 해석하지 않도록 합니다. */
function yamlString(value: string): string {
  if (/^\d+\.\d+\.\d+$/.test(value)) return value;
  const plain =
    /^[\p{L}_$/]/u.test(value) &&
    !/^(?:null|true|false|yes|no|y|n|on|off)$/i.test(value) &&
    !/[\t\n\r:#'"\\]|\s$/u.test(value);
  return plain ? value : JSON.stringify(value);
}

/** OpenAPI 객체를 들여쓰기 두 칸의 YAML로 변환합니다. */
export function jsonToYaml(obj: unknown, indent = 0): string {
  const spaces = '  '.repeat(indent);

  if (obj === null || obj === undefined) {
    return 'null';
  }

  if (typeof obj === 'boolean' || typeof obj === 'number') {
    return String(obj);
  }

  if (typeof obj === 'string') {
    // 설명 끝에 원문에 없는 개행이 추가되지 않게 합니다.
    if (obj.includes('\n') && !/^\s|\r|\n$/.test(obj)) {
      const lines = obj.split('\n');
      return '|-\n' + lines.map((line) => (line ? spaces + '  ' + line : '')).join('\n');
    }
    return yamlString(obj);
  }

  if (Array.isArray(obj)) {
    if (obj.length === 0) {
      return '[]';
    }

    return obj.map((item) => `\n${spaces}- ${jsonToYaml(item, indent + 1).trimStart()}`).join('');
  }

  if (typeof obj === 'object') {
    const entries = Object.entries(obj);
    if (entries.length === 0) {
      return '{}';
    }

    return entries
      .map(([key, value]) => {
        const yamlValue = jsonToYaml(value, indent + 1);
        const separator = yamlValue.startsWith('\n') ? ':' : ': ';
        return `\n${spaces}${yamlString(key)}${separator}${yamlValue}`;
      })
      .join('');
  }

  return String(obj);
}

// 테스트에서 YAML 변환 분기 검증을 위해 노출
export const __testOnlyJsonToYaml = jsonToYaml;
