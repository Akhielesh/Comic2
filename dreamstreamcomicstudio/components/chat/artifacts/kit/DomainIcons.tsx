import React from 'react';
import { Icon, type IconName } from '../../../icons';

// The names the chat kit has always used, drawn from the app's one icon set (components/icons, docs/design/icons.md).
// New code takes <Icon name="…"/> or iconFor(…) from there; these stay so nothing that uses them has to change.

export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

const Named: React.FC<IconProps & { name: IconName; label: string }> = ({ label, ...props }) => (
  <Icon {...props} role="img" aria-label={label} style={{ display: 'inline-block' }} />
);

export const IconPlane: React.FC<IconProps> = (p) => <Named {...p} name="plane" label="plane" />;
export const IconHotel: React.FC<IconProps> = (p) => <Named {...p} name="hotel" label="hotel" />;
export const IconRoute: React.FC<IconProps> = (p) => <Named {...p} name="route" label="route" />;
export const IconCompass: React.FC<IconProps> = (p) => <Named {...p} name="compass" label="compass" />;
export const IconLuggage: React.FC<IconProps> = (p) => <Named {...p} name="luggage" label="luggage" />;
export const IconBeach: React.FC<IconProps> = (p) => <Named {...p} name="beach" label="beach" />;
export const IconMountain: React.FC<IconProps> = (p) => <Named {...p} name="mountain" label="mountain" />;
export const IconTicket: React.FC<IconProps> = (p) => <Named {...p} name="ticket" label="ticket" />;
export const IconTrendUp: React.FC<IconProps> = (p) => <Named {...p} name="trend-up" label="trend up" />;
export const IconTrendDown: React.FC<IconProps> = (p) => <Named {...p} name="trend-down" label="trend down" />;
export const IconCoins: React.FC<IconProps> = (p) => <Named {...p} name="coins" label="coins" />;
export const IconBank: React.FC<IconProps> = (p) => <Named {...p} name="bank" label="bank" />;
export const IconWallet: React.FC<IconProps> = (p) => <Named {...p} name="wallet" label="wallet" />;
export const IconCandles: React.FC<IconProps> = (p) => <Named {...p} name="candlestick" label="candles" />;
export const IconPie: React.FC<IconProps> = (p) => <Named {...p} name="chart-pie" label="pie chart" />;
export const IconReceipt: React.FC<IconProps> = (p) => <Named {...p} name="receipt" label="receipt" />;
export const IconNewspaper: React.FC<IconProps> = (p) => <Named {...p} name="newspaper" label="newspaper" />;
export const IconBroadcast: React.FC<IconProps> = (p) => <Named {...p} name="broadcast" label="broadcast" />;
export const IconGlobe: React.FC<IconProps> = (p) => <Named {...p} name="globe" label="globe" />;
export const IconMegaphone: React.FC<IconProps> = (p) => <Named {...p} name="megaphone" label="megaphone" />;
export const IconCalendar: React.FC<IconProps> = (p) => <Named {...p} name="calendar" label="calendar" />;
export const IconChecklist: React.FC<IconProps> = (p) => <Named {...p} name="checklist" label="checklist" />;
export const IconTarget: React.FC<IconProps> = (p) => <Named {...p} name="target" label="target" />;
export const IconClock: React.FC<IconProps> = (p) => <Named {...p} name="clock" label="clock" />;
export const IconFlag: React.FC<IconProps> = (p) => <Named {...p} name="flag" label="flag" />;
export const IconBell: React.FC<IconProps> = (p) => <Named {...p} name="bell" label="bell" />;
export const IconFork: React.FC<IconProps> = (p) => <Named {...p} name="restaurant" label="restaurant" />;
export const IconCoffee: React.FC<IconProps> = (p) => <Named {...p} name="coffee" label="coffee" />;
export const IconBag: React.FC<IconProps> = (p) => <Named {...p} name="bag" label="shopping" />;
export const IconPin: React.FC<IconProps> = (p) => <Named {...p} name="pin" label="pin" />;
export const IconChip: React.FC<IconProps> = (p) => <Named {...p} name="chip" label="chip" />;
export const IconCode: React.FC<IconProps> = (p) => <Named {...p} name="code" label="code" />;
export const IconCloud: React.FC<IconProps> = (p) => <Named {...p} name="cloud" label="cloud" />;
export const IconDatabase: React.FC<IconProps> = (p) => <Named {...p} name="database" label="database" />;
export const IconRobot: React.FC<IconProps> = (p) => <Named {...p} name="robot" label="robot" />;
export const IconRocket: React.FC<IconProps> = (p) => <Named {...p} name="rocket" label="rocket" />;
export const IconHeartPulse: React.FC<IconProps> = (p) => <Named {...p} name="heartbeat" label="health" />;
export const IconDumbbell: React.FC<IconProps> = (p) => <Named {...p} name="gym" label="fitness" />;
export const IconLeaf: React.FC<IconProps> = (p) => <Named {...p} name="leaf" label="wellness" />;
export const IconActivity: React.FC<IconProps> = (p) => <Named {...p} name="activity" label="vitals" />;
export const IconFlask: React.FC<IconProps> = (p) => <Named {...p} name="flask" label="flask" />;
export const IconAtom: React.FC<IconProps> = (p) => <Named {...p} name="atom" label="atom" />;
export const IconDna: React.FC<IconProps> = (p) => <Named {...p} name="dna" label="dna" />;
export const IconTrophy: React.FC<IconProps> = (p) => <Named {...p} name="trophy" label="trophy" />;
export const IconMedal: React.FC<IconProps> = (p) => <Named {...p} name="medal" label="medal" />;
export const IconBall: React.FC<IconProps> = (p) => <Named {...p} name="football" label="sports ball" />;
export const IconFilm: React.FC<IconProps> = (p) => <Named {...p} name="film" label="film" />;
export const IconMusic: React.FC<IconProps> = (p) => <Named {...p} name="music" label="music" />;
export const IconCamera: React.FC<IconProps> = (p) => <Named {...p} name="camera" label="camera" />;
export const IconHeadphones: React.FC<IconProps> = (p) => <Named {...p} name="headphones" label="headphones" />;
export const IconMail: React.FC<IconProps> = (p) => <Named {...p} name="mail" label="mail" />;
export const IconChat: React.FC<IconProps> = (p) => <Named {...p} name="chat" label="chat" />;
export const IconPhone: React.FC<IconProps> = (p) => <Named {...p} name="call" label="phone" />;
export const IconShare: React.FC<IconProps> = (p) => <Named {...p} name="share" label="share" />;
export const IconSliders: React.FC<IconProps> = (p) => <Named {...p} name="sliders" label="settings" />;
export const IconWrench: React.FC<IconProps> = (p) => <Named {...p} name="wrench" label="tools" />;
export const IconShield: React.FC<IconProps> = (p) => <Named {...p} name="shield" label="security" />;
export const IconKey: React.FC<IconProps> = (p) => <Named {...p} name="key" label="key" />;
export const IconLink: React.FC<IconProps> = (p) => <Named {...p} name="link" label="link" />;
export const IconSearch: React.FC<IconProps> = (p) => <Named {...p} name="search" label="search" />;
export const IconBook: React.FC<IconProps> = (p) => <Named {...p} name="book-open" label="book" />;
export const IconGradCap: React.FC<IconProps> = (p) => <Named {...p} name="graduation" label="education" />;
export const IconPencil: React.FC<IconProps> = (p) => <Named {...p} name="pencil" label="write" />;
export const IconLightbulb: React.FC<IconProps> = (p) => <Named {...p} name="idea" label="idea" />;
export const IconPizza: React.FC<IconProps> = (p) => <Named {...p} name="pizza" label="pizza" />;
export const IconWine: React.FC<IconProps> = (p) => <Named {...p} name="wine" label="drinks" />;
export const IconIceCream: React.FC<IconProps> = (p) => <Named {...p} name="ice-cream" label="dessert" />;
export const IconCar: React.FC<IconProps> = (p) => <Named {...p} name="car" label="car" />;
export const IconTrain: React.FC<IconProps> = (p) => <Named {...p} name="train" label="train" />;
export const IconBus: React.FC<IconProps> = (p) => <Named {...p} name="bus" label="bus" />;
export const IconBike: React.FC<IconProps> = (p) => <Named {...p} name="bike" label="bike" />;
export const IconBitcoin: React.FC<IconProps> = (p) => <Named {...p} name="bitcoin" label="bitcoin" />;
export const IconBlockchain: React.FC<IconProps> = (p) => <Named {...p} name="blockchain" label="blockchain" />;
export const IconTree: React.FC<IconProps> = (p) => <Named {...p} name="park" label="tree" />;
export const IconDroplet: React.FC<IconProps> = (p) => <Named {...p} name="water" label="water" />;
export const IconFire: React.FC<IconProps> = (p) => <Named {...p} name="flame" label="fire" />;
export const IconCart: React.FC<IconProps> = (p) => <Named {...p} name="cart" label="cart" />;
export const IconGift: React.FC<IconProps> = (p) => <Named {...p} name="gift" label="gift" />;
export const IconTag: React.FC<IconProps> = (p) => <Named {...p} name="tag" label="tag" />;
export const IconPercent: React.FC<IconProps> = (p) => <Named {...p} name="percent" label="discount" />;
export const IconHome: React.FC<IconProps> = (p) => <Named {...p} name="home" label="home" />;
export const IconStar: React.FC<IconProps> = (p) => <Named {...p} name="star" label="star" />;

export interface DomainIconDef {
  name: string;
  category: 'Travel' | 'Finance' | 'News' | 'Planning' | 'Places' | 'Tech' | 'Health' | 'Science' | 'Sports' | 'Media' | 'Tools' | 'Education' | 'Food' | 'Transit' | 'Crypto' | 'Nature' | 'Commerce';
  keywords: string[];
  Icon: React.FC<IconProps>;
}

export const DOMAIN_ICONS: DomainIconDef[] = [
  { name: 'Plane', category: 'Travel', keywords: ['flight', 'fly', 'trip', 'airport', 'travel'], Icon: IconPlane },
  { name: 'Hotel', category: 'Travel', keywords: ['stay', 'bed', 'lodging', 'room'], Icon: IconHotel },
  { name: 'Route', category: 'Travel', keywords: ['directions', 'path', 'journey', 'navigate'], Icon: IconRoute },
  { name: 'Compass', category: 'Travel', keywords: ['explore', 'navigate', 'direction'], Icon: IconCompass },
  { name: 'Luggage', category: 'Travel', keywords: ['suitcase', 'bag', 'pack', 'trip'], Icon: IconLuggage },
  { name: 'Beach', category: 'Travel', keywords: ['vacation', 'holiday', 'sea', 'umbrella'], Icon: IconBeach },
  { name: 'Mountain', category: 'Travel', keywords: ['hike', 'peak', 'outdoor', 'nature'], Icon: IconMountain },
  { name: 'Ticket', category: 'Travel', keywords: ['booking', 'pass', 'event', 'admission'], Icon: IconTicket },
  { name: 'Trend up', category: 'Finance', keywords: ['gain', 'bull', 'growth', 'rise', 'stock'], Icon: IconTrendUp },
  { name: 'Trend down', category: 'Finance', keywords: ['loss', 'bear', 'fall', 'drop', 'stock'], Icon: IconTrendDown },
  { name: 'Coins', category: 'Finance', keywords: ['money', 'cash', 'crypto', 'savings'], Icon: IconCoins },
  { name: 'Bank', category: 'Finance', keywords: ['institution', 'finance', 'account'], Icon: IconBank },
  { name: 'Wallet', category: 'Finance', keywords: ['money', 'payment', 'budget'], Icon: IconWallet },
  { name: 'Candles', category: 'Finance', keywords: ['chart', 'trading', 'ohlc', 'market'], Icon: IconCandles },
  { name: 'Pie', category: 'Finance', keywords: ['allocation', 'portfolio', 'share', 'chart'], Icon: IconPie },
  { name: 'Receipt', category: 'Finance', keywords: ['expense', 'invoice', 'spend', 'bill'], Icon: IconReceipt },
  { name: 'Newspaper', category: 'News', keywords: ['article', 'headlines', 'press', 'read'], Icon: IconNewspaper },
  { name: 'Broadcast', category: 'News', keywords: ['live', 'signal', 'stream', 'feed'], Icon: IconBroadcast },
  { name: 'Globe', category: 'News', keywords: ['world', 'international', 'web', 'global'], Icon: IconGlobe },
  { name: 'Megaphone', category: 'News', keywords: ['announce', 'alert', 'promote'], Icon: IconMegaphone },
  { name: 'Calendar', category: 'Planning', keywords: ['schedule', 'date', 'event', 'agenda'], Icon: IconCalendar },
  { name: 'Checklist', category: 'Planning', keywords: ['todo', 'tasks', 'list', 'done'], Icon: IconChecklist },
  { name: 'Target', category: 'Planning', keywords: ['goal', 'aim', 'objective', 'focus'], Icon: IconTarget },
  { name: 'Clock', category: 'Planning', keywords: ['time', 'countdown', 'schedule'], Icon: IconClock },
  { name: 'Flag', category: 'Planning', keywords: ['milestone', 'goal', 'mark'], Icon: IconFlag },
  { name: 'Bell', category: 'Planning', keywords: ['alert', 'reminder', 'notify'], Icon: IconBell },
  { name: 'Restaurant', category: 'Places', keywords: ['food', 'dining', 'eat', 'fork'], Icon: IconFork },
  { name: 'Coffee', category: 'Places', keywords: ['cafe', 'drink', 'tea', 'break'], Icon: IconCoffee },
  { name: 'Shopping', category: 'Places', keywords: ['store', 'retail', 'buy', 'bag'], Icon: IconBag },
  { name: 'Pin', category: 'Places', keywords: ['location', 'map', 'place', 'marker'], Icon: IconPin },
  { name: 'Chip', category: 'Tech', keywords: ['cpu', 'processor', 'hardware', 'compute'], Icon: IconChip },
  { name: 'Code', category: 'Tech', keywords: ['dev', 'programming', 'brackets', 'software'], Icon: IconCode },
  { name: 'Cloud', category: 'Tech', keywords: ['server', 'hosting', 'sync', 'storage'], Icon: IconCloud },
  { name: 'Database', category: 'Tech', keywords: ['data', 'store', 'sql', 'records'], Icon: IconDatabase },
  { name: 'Robot', category: 'Tech', keywords: ['ai', 'bot', 'agent', 'automation'], Icon: IconRobot },
  { name: 'Rocket', category: 'Tech', keywords: ['launch', 'startup', 'ship', 'fast'], Icon: IconRocket },
  { name: 'Health', category: 'Health', keywords: ['heart', 'pulse', 'medical', 'vitals'], Icon: IconHeartPulse },
  { name: 'Fitness', category: 'Health', keywords: ['gym', 'workout', 'weights', 'exercise'], Icon: IconDumbbell },
  { name: 'Wellness', category: 'Health', keywords: ['leaf', 'nature', 'calm', 'eco'], Icon: IconLeaf },
  { name: 'Vitals', category: 'Health', keywords: ['activity', 'heartbeat', 'monitor', 'pulse'], Icon: IconActivity },
  { name: 'Flask', category: 'Science', keywords: ['lab', 'chemistry', 'experiment', 'research'], Icon: IconFlask },
  { name: 'Atom', category: 'Science', keywords: ['physics', 'nuclear', 'particle', 'science'], Icon: IconAtom },
  { name: 'DNA', category: 'Science', keywords: ['biology', 'genetics', 'helix', 'health'], Icon: IconDna },
  { name: 'Trophy', category: 'Sports', keywords: ['win', 'champion', 'award', 'first'], Icon: IconTrophy },
  { name: 'Medal', category: 'Sports', keywords: ['award', 'rank', 'achievement', 'win'], Icon: IconMedal },
  { name: 'Ball', category: 'Sports', keywords: ['soccer', 'football', 'game', 'play'], Icon: IconBall },
  { name: 'Film', category: 'Media', keywords: ['movie', 'video', 'cinema', 'watch'], Icon: IconFilm },
  { name: 'Music', category: 'Media', keywords: ['song', 'audio', 'track', 'play'], Icon: IconMusic },
  { name: 'Camera', category: 'Media', keywords: ['photo', 'picture', 'shoot', 'lens'], Icon: IconCamera },
  { name: 'Headphones', category: 'Media', keywords: ['audio', 'podcast', 'listen', 'sound'], Icon: IconHeadphones },
  { name: 'Mail', category: 'Media', keywords: ['email', 'message', 'inbox', 'send'], Icon: IconMail },
  { name: 'Chat', category: 'Media', keywords: ['message', 'talk', 'comment', 'reply'], Icon: IconChat },
  { name: 'Phone', category: 'Media', keywords: ['call', 'contact', 'telephone', 'dial'], Icon: IconPhone },
  { name: 'Share', category: 'Media', keywords: ['network', 'send', 'connect', 'distribute'], Icon: IconShare },
  { name: 'Settings', category: 'Tools', keywords: ['controls', 'sliders', 'config', 'preferences'], Icon: IconSliders },
  { name: 'Wrench', category: 'Tools', keywords: ['tools', 'fix', 'repair', 'build'], Icon: IconWrench },
  { name: 'Shield', category: 'Tools', keywords: ['security', 'protect', 'safe', 'privacy'], Icon: IconShield },
  { name: 'Key', category: 'Tools', keywords: ['access', 'auth', 'password', 'secret'], Icon: IconKey },
  { name: 'Link', category: 'Tools', keywords: ['url', 'chain', 'connect', 'hyperlink'], Icon: IconLink },
  { name: 'Search', category: 'Tools', keywords: ['find', 'magnify', 'lookup', 'query'], Icon: IconSearch },
  { name: 'Book', category: 'Education', keywords: ['read', 'learn', 'guide', 'docs'], Icon: IconBook },
  { name: 'Grad cap', category: 'Education', keywords: ['school', 'study', 'degree', 'learn'], Icon: IconGradCap },
  { name: 'Pencil', category: 'Education', keywords: ['write', 'edit', 'note', 'draw'], Icon: IconPencil },
  { name: 'Idea', category: 'Education', keywords: ['lightbulb', 'insight', 'tip', 'inspiration'], Icon: IconLightbulb },
  { name: 'Pizza', category: 'Food', keywords: ['restaurant', 'dining', 'slice', 'italian'], Icon: IconPizza },
  { name: 'Drinks', category: 'Food', keywords: ['wine', 'bar', 'glass', 'beverage'], Icon: IconWine },
  { name: 'Dessert', category: 'Food', keywords: ['ice cream', 'sweet', 'treat', 'cone'], Icon: IconIceCream },
  { name: 'Car', category: 'Transit', keywords: ['drive', 'auto', 'vehicle', 'rental'], Icon: IconCar },
  { name: 'Train', category: 'Transit', keywords: ['rail', 'metro', 'subway', 'commute'], Icon: IconTrain },
  { name: 'Bus', category: 'Transit', keywords: ['transit', 'coach', 'public', 'commute'], Icon: IconBus },
  { name: 'Bike', category: 'Transit', keywords: ['cycle', 'bicycle', 'ride', 'eco'], Icon: IconBike },
  { name: 'Bitcoin', category: 'Crypto', keywords: ['btc', 'coin', 'token', 'currency'], Icon: IconBitcoin },
  { name: 'Blockchain', category: 'Crypto', keywords: ['blocks', 'web3', 'ledger', 'chain'], Icon: IconBlockchain },
  { name: 'Tree', category: 'Nature', keywords: ['forest', 'park', 'eco', 'plant'], Icon: IconTree },
  { name: 'Water', category: 'Nature', keywords: ['droplet', 'rain', 'liquid', 'hydration'], Icon: IconDroplet },
  { name: 'Fire', category: 'Nature', keywords: ['flame', 'hot', 'trending', 'streak'], Icon: IconFire },
  { name: 'Cart', category: 'Commerce', keywords: ['shop', 'buy', 'checkout', 'store'], Icon: IconCart },
  { name: 'Gift', category: 'Commerce', keywords: ['present', 'reward', 'box', 'offer'], Icon: IconGift },
  { name: 'Tag', category: 'Commerce', keywords: ['price', 'label', 'sale', 'category'], Icon: IconTag },
  { name: 'Discount', category: 'Commerce', keywords: ['percent', 'sale', 'deal', 'off'], Icon: IconPercent },
  { name: 'Home', category: 'Places', keywords: ['house', 'address', 'main', 'dashboard'], Icon: IconHome },
  { name: 'Star', category: 'Planning', keywords: ['favorite', 'rating', 'bookmark', 'priority'], Icon: IconStar }
];
