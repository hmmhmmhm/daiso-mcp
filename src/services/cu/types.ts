/**
 * CU 서비스 전용 타입 정의
 */

type SeoulSource = 'seoul_oa_16483' | 'seoul_oa_16144';

export interface CuStore {
  coordinateSource?: SeoulSource;
  coordinateDate?: string;
  storeCode: string;
  storeName: string;
  phone: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  distanceM: number | null;
  stock: number | null;
  deliveryYn: boolean | null;
  pickupYn: boolean | null;
  reserveYn: boolean | null;
  services?: string[];
}

export type CuDirectoryResult = {
  totalCount: number;
  stores: CuStore[];
  storeSource?: 'official_website';
  storeNotice?: string;
  coordinateSource?: SeoulSource | 'seoul_oa_16483_16144';
  coordinateDate?: string;
  partial?: boolean;
};

export interface CuLocalDirectory {
  (
    args: {
      latitude?: number;
      longitude?: number;
      keyword: string;
      limit: number;
      timeout: number;
    },
    direct: () => Promise<CuDirectoryResult>,
  ): Promise<CuDirectoryResult>;
  enrichKeyword?: (result: CuDirectoryResult) => Promise<CuDirectoryResult>;
}

export interface CuStockItem {
  itemCode: string;
  onItemNo: string;
  itemName: string;
  price: number | null;
  pickupYn: boolean | null;
  deliveryYn: boolean | null;
  reserveYn: boolean | null;
  services?: string[];
}

interface CuStoreRecord {
  storeCd?: string;
  storeNm?: string;
  storeTelNo?: string | null;
  addrFst?: string | null;
  addrDetail?: string | null;
  doroStoreAddr1?: string | null;
  doroStoreAddr2?: string | null;
  latVal?: number | string;
  longVal?: number | string;
  distance?: number | string;
  stock?: number | string | null;
  deliveryYn?: string;
  deliveryPickYn?: string;
  jumpoPickYn?: string;
  reserveYn?: string;
}

export interface CuStoreResponse {
  totalCnt?: number;
  storeList?: CuStoreRecord[];
}

interface CuStockFields {
  item_cd?: string;
  on_item_no?: string;
  item_nm?: string;
  hyun_maega?: number | string;
  pickup_yn?: string;
  deliv_yn?: string;
  reserv_yn?: string;
}

interface CuStockRow {
  fields?: CuStockFields;
}

export interface CuStockMainResponse {
  resp_cd?: string;
  spellModifyYn?: string;
  data?: {
    stockResult?: {
      result?: {
        total_count?: number | string;
        rows?: CuStockRow[];
      };
    };
  };
}
