// The cards of markets and money in the gallery. The data is in marketDemo.ts.
import React from 'react';
import { CentralBankWatch } from '../artifacts/CentralBankWatch';
import { CompanyFilingsCard } from '../artifacts/CompanyFilingsCard';
import { ComparisonChart } from '../artifacts/ComparisonChart';
import { DebtClock } from '../artifacts/DebtClock';
import { EarningsCountdown } from '../artifacts/EarningsCountdown';
import { EconCalendar } from '../artifacts/EconCalendar';
import { FinanceTerminal } from '../artifacts/FinanceTerminal';
import { HeatmapCard } from '../artifacts/HeatmapCard';
import { MacroTiles } from '../artifacts/MacroTiles';
import { MarketCard } from '../artifacts/MarketCard';
import { MarketSentiment } from '../artifacts/MarketSentiment';
import { PnlCalendar } from '../artifacts/PnlCalendar';
import { PortfolioCard } from '../artifacts/PortfolioCard';
import { TickerTape } from '../artifacts/TickerTape';
import { YieldCurveCard } from '../artifacts/YieldCurveCard';
import {
  appleQuote, bentCurve, coinMood, companyReports, comparison, debtDay, fewDays, indicators, marketTerminal, morningTape, nationalDebt, oddTape, oldMood, oneBank, oneIndicator, oneReport, oldTerminal, onlyFilings,
  patchySavings, plainMap, rateSetters, releaseDays, releases, reportingSoon, savings, sectorMap, shortComparison, tinyCoin, tradingDays, treasuryCurve
} from './marketDemo';

interface MarketDemo {
  title: string;
  type: string;
  category: 'Finance';
  state?: true;
  node: React.ReactNode;
}
const best = (type: string, title: string, node: React.ReactNode): MarketDemo => ({ title, type, category: 'Finance', node });
const hard = (type: string, title: string, node: React.ReactNode): MarketDemo => ({ title, type, category: 'Finance', state: true, node });

export const MARKET_DEMOS: MarketDemo[] = [
  best('stock_quote', 'Quote (what moved and against what, a line to read, results and dividends on it)', <MarketCard data={appleQuote()} />),
  hard('stock_quote', 'Quote (a coin worth a fraction of a cent, little known about it)', <MarketCard data={tinyCoin()} />),
  best('stock_comparison', 'Comparison (from the same day, together or apart, best and worst stretch)', <ComparisonChart data={comparison()} />),
  hard('stock_comparison', 'Comparison (two currencies, one that began late, one not found)', <ComparisonChart data={shortComparison()} />),
  best('market_heatmap', 'Market map (sized by market value, groups that open)', <HeatmapCard data={sectorMap()} />),
  hard('market_heatmap', 'Market map (equal tiles, one without a change)', <HeatmapCard data={plainMap()} />),
  best('finance_terminal', 'Market dashboard (markets, one share, a list, the map, headlines)', <FinanceTerminal data={marketTerminal()} />),
  hard('finance_terminal', 'Market dashboard (saved before it had quotes, one not found)', <FinanceTerminal data={oldTerminal()} />),
  best('ticker_tape', 'Several prices at once (each with its month)', <TickerTape data={morningTape()} />),
  hard('ticker_tape', 'Several prices (kept from earlier, two not found)', <TickerTape data={oddTape()} />),
  best('market_sentiment', 'Fear and greed (today against its own year)', <MarketSentiment data={coinMood()} />),
  hard('market_sentiment', 'Fear and greed (saved earlier, two markets)', <MarketSentiment data={oldMood()} />),
  best('yield_curve', 'Yield curve (what each term pays, against a month and a year ago)', <YieldCurveCard data={treasuryCurve()} />),
  hard('yield_curve', 'Yield curve (short terms pay more, a year ago not read)', <YieldCurveCard data={bentCurve()} />),
  best('portfolio', 'Portfolio (worth, what moved it, where it leans, its year against an index)', <PortfolioCard data={savings()} />),
  hard('portfolio', 'Portfolio (one not priced, one without a rate)', <PortfolioCard data={patchySavings()} />),
  best('macro_tiles', 'Economy (the reading, the line behind it, when the next one comes)', <MacroTiles data={indicators()} />),
  hard('macro_tiles', 'Economy (one reading under zero, one not found)', <MacroTiles data={oneIndicator()} />),
  best('econ_calendar', 'Economic calendar (what comes next, expected against the last)', <EconCalendar data={releases()} />),
  hard('econ_calendar', 'Economic calendar (days only)', <EconCalendar data={releaseDays()} />),
  best('earnings_calendar', 'Results dates (who is next, expected, past quarters)', <EarningsCountdown data={reportingSoon()} />),
  hard('earnings_calendar', 'Results dates (a date and nothing else)', <EarningsCountdown data={oneReport()} />),
  best('central_bank_watch', 'Central bank rates (on one scale, last move, next meeting)', <CentralBankWatch data={rateSetters()} />),
  hard('central_bank_watch', 'Central bank rates (one bank, no past)', <CentralBankWatch data={oneBank()} />),
  best('company_filings', 'Company reports (sales, profit, each figure with its filing)', <CompanyFilingsCard data={companyReports()} />),
  hard('company_filings', 'Company reports (nothing reported yet)', <CompanyFilingsCard data={onlyFilings()} />),
  best('pnl_calendar', 'Trading days (months of them, good and bad runs)', <PnlCalendar data={tradingDays()} />),
  hard('pnl_calendar', 'Trading days (three of them)', <PnlCalendar data={fewDays()} />),
  best('debt_clock', 'National debt (published, and counting on at its pace)', <DebtClock data={nationalDebt()} />),
  hard('debt_clock', 'National debt (one published figure)', <DebtClock data={debtDay()} />)
];
