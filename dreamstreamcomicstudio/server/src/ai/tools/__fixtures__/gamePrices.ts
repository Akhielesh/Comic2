// CheapShark answers in the shape its documentation gives (apidocs.cheapshark.com). Games, prices and votes are made up.

export const STORES = [
  { storeID: '1', storeName: 'Steam', isActive: 1, images: { banner: '/img/stores/banners/0.png', logo: '/img/stores/logos/0.png', icon: '/img/stores/icons/0.png' } },
  { storeID: '7', storeName: 'GOG', isActive: 1, images: { banner: '', logo: '', icon: '' } },
  { storeID: '8', storeName: 'Closed Shop', isActive: 0, images: { banner: '', logo: '', icon: '' } },
  { storeID: '15', storeName: 'Fanatical', isActive: 1, images: { banner: '', logo: '', icon: '' } }
];

export const deal = (o: Record<string, unknown>) => ({
  internalName: 'LANTERNKEEP2', title: 'Lantern Keep II', metacriticLink: '/game/lantern-keep-ii/', dealID: 'ab%2BcD1x%3D', storeID: '1', gameID: '1001', salePrice: '14.99', normalPrice: '29.99', isOnSale: '1',
  savings: '50.016672', metacriticScore: '88', steamRatingText: 'Very Positive', steamRatingPercent: '91', steamRatingCount: '18234', steamAppID: '900001', releaseDate: 1715040000, lastChange: 1766000000,
  dealRating: '8.7', thumb: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/900001/capsule_sm_120.jpg?t=1', ...o
});

export const DEALS = [
  deal({}),
  deal({ dealID: 'zz9%3D', storeID: '15', salePrice: '12.74', savings: '57.5' }),
  deal({ dealID: 'old1234', storeID: '8', salePrice: '1.00' }),
  deal({ title: 'Lantern Keep II Soundtrack', gameID: '1002', dealID: 'ost1234', salePrice: '4.99', normalPrice: '9.99', metacriticScore: '0', steamRatingPercent: '0', steamRatingCount: '0', steamRatingText: null, metacriticLink: null, releaseDate: 0 }),
  deal({ title: 'Salt Harbor', gameID: '1003', dealID: 'salt1234', salePrice: '0.00', normalPrice: '19.99', steamRatingPercent: '64', steamRatingCount: '88', thumb: 'http://evil.example/x.jpg' })
];

export const LOOKUP = {
  '1001': {
    info: { title: 'Lantern Keep II', steamAppID: '900001', thumb: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/900001/capsule_sm_120.jpg?t=1' },
    cheapestPriceEver: { price: '11.99', date: 1732060800 },
    deals: [
      { storeID: '1', dealID: 'ab%2BcD1x%3D', price: '14.99', retailPrice: '29.99', savings: '50.016672' },
      { storeID: '7', dealID: 'gog12345', price: '29.99', retailPrice: '29.99', savings: '0.000000' },
      { storeID: '15', dealID: 'zz9%3D', price: '12.74', retailPrice: '29.99', savings: '57.5' }
    ]
  },
  '1003': { info: { title: 'Salt Harbor', steamAppID: null, thumb: '' }, cheapestPriceEver: { price: '0.00', date: 0 }, deals: [{ storeID: '7', dealID: 'salt1234', price: '0.00', retailPrice: '19.99', savings: '100' }] }
};

export const NAMES = [{ gameID: '1009', steamAppID: null, cheapest: '8.49', cheapestDealID: 'q123456', external: 'Paper Moons', internalName: 'PAPERMOONS', thumb: '' }];
