export type PlaceCategory = 'restaurant' | 'cafe' | 'food' | 'dessert' | 'all';

export interface NearbyPlace {
  name: string;
  category: string;
  address: string;
  roadAddress: string;
  phone: string;
  link?: string;
  longitude: number | null;
  latitude: number | null;
  raw: Record<string, unknown>;
}

export type LocalPlaces = (input: {
  location?: string;
  keyword?: string;
  category?: PlaceCategory;
  limit?: number;
  sort?: 'random' | 'comment';
  timeoutMs?: number;
}) => Promise<PlacesSearchResult>;

export interface PlacesSearchResult {
  provider: 'naverLocal' | 'seoulOpenData';
  sourceUrls?: string[];
  notice?: string;
  partial?: boolean;
  fetchedAt?: string;
  searchMode: 'keyword';
  query: string;
  category: PlaceCategory;
  location: string;
  totalCount: number;
  count: number;
  places: NearbyPlace[];
}
