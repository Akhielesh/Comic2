// Coin prices (coins.ts) and fiat exchange rates (fx.ts) as tools.

import type { NextRoute } from '../../../../apiTypes.js';
import { orStopped } from '../../lib/cache.js';
import { coinQuote, findCoin } from './coins.js';
import { FX_OPEN_SOURCE, fxCitations, fxNumber, isCurrencyCode, latestRates } from './fx.js';
import { stampText } from './stamp.js';
import type { ChatTool } from './types.js';

export { cgPlanIsPro, resolveKnownCoin } from './coins.js';

/** Enough figures to tell a small coin's price: "$0.000011", never "0.00". */
const money = (n: number, currency: string): string =>
  `${n.toLocaleString('en-US', Math.abs(n) >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 })} ${currency}`;

export const cryptoPriceTool: ChatTool = {
  name: 'crypto_price',
  description:
    'Get the current price, market cap and 24h change of a cryptocurrency. Use whenever the user asks about a crypto/coin/token price (Bitcoin, Ethereum, Solana, Dogecoin, etc.) — NOT get_stock, which is for equities/indices.',
  parameters: {
    type: 'object',
    properties: {
      coin: { type: 'string', description: 'Coin name or symbol, e.g. "bitcoin", "BTC", "ethereum", "solana".' },
      vs: { type: 'string', description: 'Fiat currency to price in (default "usd"), e.g. "usd", "eur", "gbp".' }
    },
    required: ['coin']
  },
  execute: async (args, signal) => {
    const asked = String(args?.coin || '').trim();
    const vs = String(args?.vs || 'usd').trim().toLowerCase() || 'usd';
    if (!asked) return { content: 'No coin was provided.', failure: 'input' };
    if (!/^[a-z]{3,5}$/.test(vs)) return { content: 'Pass the currency as a code, e.g. "usd" or "eur".', failure: 'input' };
    try {
      const found = await orStopped(findCoin(asked), signal);
      if (!found) {
        return {
          content: `No coin is listed under "${asked}". No card was shown. Say so in one line and ask for the coin's full name. Do NOT invent a price.`,
          failure: 'empty',
          routes: [{ kind: 'compose', label: 'Try another coin', hint: 'Type its full name.', text: 'What is the price of ' }],
          notice: { level: 'warn', message: `No coin is listed under "${asked}".`, fix: 'Try its full name.' }
        };
      }
      if ('choices' in found) {
        const names = found.choices.map((c) => `${c.name} (${c.symbol.toUpperCase()}${c.rank ? `, #${c.rank} by size` : ''})`);
        return {
          content: `More than one coin goes by "${asked}": ${names.join('; ')}. No card was shown. Ask the user which one, naming these; then call this tool again with its full name. Do NOT pick one and do NOT give a price.`,
          failure: 'empty',
          routes: found.choices.map((c): NextRoute => ({
            kind: 'send',
            label: `${c.name} (${c.symbol.toUpperCase()})`,
            ...(c.rank ? { hint: `Number ${c.rank} by size.` } : {}),
            text: `What is the price of the coin ${c.name} (${c.symbol.toUpperCase()})?`
          }))
        };
      }
      const quote = await orStopped(coinQuote(found.coin, vs), signal);
      const cap = quote.stats?.marketCap;
      const code = quote.currency ?? vs.toUpperCase();
      const fromCoinGecko = quote.stamp?.source === 'CoinGecko';
      return {
        content: [
          `${quote.name} (${quote.symbol}): ${money(quote.price, code)}`,
          quote.changePercent !== undefined ? ` (${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent.toFixed(2)}% ${fromCoinGecko ? 'in 24 hours' : 'since the last daily price, not over 24 hours'})` : ' (24-hour change not known)',
          cap ? `, market cap ${Math.round(cap).toLocaleString('en-US')} ${code}` : '',
          found.coin.rank ? `, number ${found.coin.rank} by size` : '',
          `. ${stampText(quote.stamp)} A price card is shown to the user: add a short read, not the numbers again.`
        ].join(''),
        artifacts: [{ type: 'stock_quote', data: quote }],
        // CoinGecko's licence asks for these words; another source is cited under its own name.
        citations: quote.stamp?.url ? [{ url: quote.stamp.url, title: fromCoinGecko ? 'Data provided by CoinGecko' : quote.stamp.source }] : []
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[coins] no price for ${asked}: ${(err as Error)?.message || 'failed'}`);
      return {
        content: `No source has a price for "${asked}" right now. No card was shown. Say that in one line. Do NOT invent a price and do NOT give one from memory, not even as a rough idea.`,
        failure: 'provider',
        routes: [
          { kind: 'retry_tool', label: 'Try again now', hint: 'Reads the price again, here.', tool: 'crypto_price', args: { coin: asked, vs } },
          { kind: 'monitor', label: 'Keep a live card here', hint: 'It fills in when a source answers, and reads again when you come back.', tool: 'crypto_price', args: { coin: asked, vs } }
        ],
        notice: { level: 'warn', message: `No live price for ${asked} right now.`, fix: 'Try again in a minute.' }
      };
    }
  }
};

export const exchangeRateTool: ChatTool = {
  name: 'exchange_rate',
  description:
    'Convert between fiat currencies / get exchange rates using daily central bank reference rates. Use whenever the user asks to convert money, "how much is X USD in EUR", or wants a currency exchange rate.',
  parameters: {
    type: 'object',
    properties: {
      from: { type: 'string', description: '3-letter source currency code, e.g. "USD".' },
      to: { type: 'string', description: '3-letter target currency code, e.g. "EUR". For multiple, comma-separate.' },
      amount: { type: 'number', description: 'Amount to convert (default 1).' }
    },
    required: ['from', 'to']
  },
  execute: async (args, signal) => {
    const from = String(args?.from || '').trim().toUpperCase();
    const targets = [...new Set(String(args?.to || '').toUpperCase().split(/[\s,]+/).filter(isCurrencyCode))].filter((c) => c !== from).slice(0, 12);
    const amount = typeof args?.amount === 'number' && Number.isFinite(args.amount) && args.amount > 0 ? args.amount : 1;
    if (!isCurrencyCode(from) || !targets.length) {
      return { content: 'Provide two different 3-letter currency codes, e.g. from "USD" to "EUR".', failure: 'input' };
    }
    try {
      const fx = await latestRates(from, targets, signal);
      const found = targets.filter((c) => fx.rates[c] !== undefined);
      if (!found.length) {
        return {
          content: `No source publishes a rate between ${from} and ${targets.join(', ')}. Say that, check the codes with the user, and do NOT give a rate from memory.`,
          failure: 'empty',
          notice: { level: 'warn', message: `No published rate for ${from} to ${targets.join(', ')}.`, fix: 'Check the currency codes.' }
        };
      }
      const lines = found.map((c) => {
        const rate = fx.rates[c];
        const kind = fx.sources[c] === FX_OPEN_SOURCE ? 'indicative rate' : 'central bank reference rate';
        const old = fx.kept.includes(c) ? ', the last one read: no source answers right now' : '';
        return `${amount} ${from} = ${fxNumber(amount * rate)} ${c} (${kind} of ${fx.dates[c]}${old})`;
      });
      if (fx.missing.length) lines.push(`No published rate for ${fx.missing.join(', ')}: say so, and do not give one from memory.`);
      lines.push('Name the date with the figure. A bank or card will charge a little more than this rate.');
      return {
        content: lines.join('\n'),
        citations: fxCitations(fx),
        ...(fx.missing.length ? { notice: { level: 'info' as const, message: `No published rate for ${fx.missing.join(', ')}.` } } : {})
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[currency] ${from}: ${(err as Error)?.message || 'failed'}`);
      return {
        content: `No source has an exchange rate for ${from} to ${targets.join(', ')} right now. Say that in one line and do NOT give a rate from memory.`,
        failure: 'provider',
        notice: { level: 'warn', message: 'Exchange rates are not available right now.', fix: 'Try again in a minute.' }
      };
    }
  }
};

export const FINANCE2_TOOLS: ChatTool[] = [cryptoPriceTool, exchangeRateTool];
