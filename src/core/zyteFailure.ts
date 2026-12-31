import { ServiceError } from './errors.js';

// 설정, 유료 API와 조회 대상의 오류를 구분합니다. 원문과 인증 정보는 포함하지 않습니다.
const hints = {
  ZYTE_INPUT_INVALID: '검색어와 요청 조건을 확인하세요. Zyte에 요청을 보내지 않았습니다.',
  ZYTE_KEY_REQUIRED: 'daiso setup zyte로 키를 설정하거나 무료 조회를 선택하세요.',
  ZYTE_KEY_INVALID: 'daiso setup status로 키 출처를 확인하고 해당 설정을 수정하세요.',
  ZYTE_ACCESS_DENIED:
    'daiso setup status로 키 출처를 확인하고 Zyte 계정의 인증과 권한을 확인하세요.',
  ZYTE_LIMIT_REACHED: 'Zyte 계정의 요금제와 사용 한도를 확인하세요.',
  ZYTE_REQUEST_FAILED:
    'Zyte 요청에 비용이 발생할 수 있습니다. 연결 상태와 사용량을 먼저 확인하세요.',
  ZYTE_DAISO_TARGET_FAILED: '다이소몰의 응답을 확인하세요. Zyte 키의 인증 결과와는 별개입니다.',
  ZYTE_SEVEN_TARGET_FAILED:
    '세븐일레븐 공식 점포찾기의 응답을 확인하세요. Zyte 키의 인증 결과와는 별개입니다.',
};

/** 호출자가 진단만 보고 유료 요청을 자동으로 반복하지 않도록 합니다. */
export class ZyteFailure extends ServiceError {
  readonly recoveryHint: string;

  constructor(code: keyof typeof hints, message: string, upstreamStatus?: number) {
    const status =
      upstreamStatus === undefined
        ? 503
        : code === 'ZYTE_LIMIT_REACHED' && upstreamStatus === 429
          ? 429
          : 502;
    super(code, message, status, false, upstreamStatus);
    this.recoveryHint = hints[code];
  }
}

export function zyteApiFailure(status: number, message: string) {
  if (status === 401 || status === 403)
    return new ZyteFailure('ZYTE_ACCESS_DENIED', message, status);
  if (status === 402 || status === 429)
    return new ZyteFailure('ZYTE_LIMIT_REACHED', message, status);
  return new ZyteFailure('ZYTE_REQUEST_FAILED', message, status);
}
