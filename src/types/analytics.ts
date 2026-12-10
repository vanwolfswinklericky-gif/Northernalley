export type AnalyticsRange = '1D' | '1W' | '1M' | '1Y' | 'All';

export interface PortfolioSnapshot {
  timestamp: string;
  value: number;
  pricingComplete: boolean;
}

export interface MarketPricePoint {
  timestamp: number;
  price: number;
}
