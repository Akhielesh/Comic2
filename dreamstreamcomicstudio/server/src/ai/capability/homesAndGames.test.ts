import { describe, expect, it } from 'vitest';
import { carTools, gameTools, homeTools, shoppingTools } from './intents.js';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the rent or buy sums are on the menu when someone weighs a home', () => {
  it.each([
    'Should I buy a home for 480,000 or keep renting for 2,600 a month?',
    'rent vs buy in Columbus',
    'is it cheaper to buy than rent right now',
    'should we buy a house or rent',
    'should I buy this condo',
    'how much house can I afford on 90k a year',
    'what can I afford for 3,000 a month? I want to buy a flat',
    'monthly payment on a 350,000 mortgage at 6.5% for 30 years',
    'how much interest will I pay on my mortgage',
    'what if I pay 200 extra a month on my home loan',
    'how big a down payment for a house do I need'
  ])('%s', (text) => {
    expect(homeTools(text)).toEqual(['rent_or_buy']);
    expect(menu(text)).toContain('rent_or_buy');
  });

  it.each([
    'rent a car or buy one',
    'should I rent a tuxedo or buy one for the wedding, a suit',
    'my landlord raised the rent, can he do that',
    'mortgage news today',
    'should I buy Nvidia stock',
    'write a story about buying a house',
    'find an apartment to rent near me',
    'what is the weather at home',
    'which monitor should I buy'
  ])('not for “%s”', (text) => expect(homeTools(text)).toEqual([]));
});

describe('game deals are on the menu when someone wants the price of a PC game', () => {
  it.each([
    'Which good PC games are on sale for under 15 dollars?',
    'is Hades on sale on Steam',
    'best steam deals this week',
    'cheap co-op games to play with a friend',
    'what is the historical low for Hollow Knight',
    'lowest price ever for a video game like Celeste',
    'open my list of games',
    'should I wait for a sale on this indie game',
    'games under $10'
  ])('%s', (text) => {
    expect(gameTools(text)).toEqual(['find_game_deals']);
    expect(menu(text)).toContain('find_game_deals');
  });

  it.each([
    'build me a game about cats',
    'play a game with me',
    'who won the football game',
    'cheap tickets for the Lakers game',
    'gamestop stock price',
    'best gaming laptop under 1000',
    'how much does a nintendo switch cost',
    'best board games for two',
    'gold at an all-time low',
    'game theory explained'
  ])('not for “%s”', (text) => expect(gameTools(text)).toEqual([]));
});

it('leaves each question to the tool it belongs to', () => {
  expect(shoppingTools('should we buy a house or rent')).toEqual([]);
  expect(carTools('should we buy a house or rent')).toEqual([]);
  expect(menu('best gaming laptop under 1000')).toContain('find_products');
  expect(menu('best gaming laptop under 1000')).not.toContain('find_game_deals');
});
