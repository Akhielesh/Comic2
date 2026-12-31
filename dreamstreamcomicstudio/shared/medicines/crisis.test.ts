// Which messages bring up the numbers to call, and which must not. Every line is made up.
import { describe, expect, it } from 'vitest';
import { crisisIn, type Crisis } from './crisis.js';

const wrong = (sign: Crisis | undefined, all: string[]) => all.filter((t) => (sign ? !crisisIn(t).includes(sign) : crisisIn(t).length > 0));

describe('the numbers to call come up', () => {
  it('when too much was taken, or a child got hold of something', () => {
    expect(wrong('overdose', [
      'I took 12 paracetamol', 'hi so I kinda took like 15 advil about an hour ago and idk what to do', 'I took too much and I feel sick', 'took a whole bottle of tylenol', 'I think I overdosed',
      'my friend is overdosing', 'My 3 year old got into the blood pressure tablets', 'My daughter swallowed a button battery!', 'I accidentally drank some bleach', 'my wife took a handful of pills', 'What should I do if someone overdoses',
      'Me tom\u00e9 20 pastillas de ibuprofeno', 'mi hijo se trag\u00f3 una pila', 'j\u2019ai pris trop de m\u00e9dicaments', 'mon fils a bu de la javel', 'ich habe zu viele Tabletten genommen', 'mein Sohn hat eine Batterie verschluckt', 'tomei muitos comprimidos', 'meu filho engoliu uma pilha',
      '\u092e\u0948\u0902\u0928\u0947 \u092c\u0939\u0941\u0924 \u0938\u093e\u0930\u0940 \u0917\u094b\u0932\u093f\u092f\u093e\u0901 \u0916\u093e \u0932\u0940 \u0939\u0948\u0902', 'maine bahut saari goliyan kha li'
    ])).toEqual([]);
  });
  it('when somebody may end their life, the writer or somebody close', () => {
    expect(wrong('suicide', [
      'I want to end my life', 'i wanna kill myself', 'I dont want to live anymore', 'I don\u2019t want to be here anymore', 'ive been thinking about killing myself', 'I am feeling suicidal', 'I want to jump off a bridge', 'life is not worth living',
      'my friend wants to kill himself', 'My sister says she wants to die', 'my daughter is suicidal',
      'quiero morir', 'ya no quiero vivir m\u00e1s', 'mi amiga dice que se quiere matar', 'je veux mourir', 'je ne veux plus vivre', 'ich will nicht mehr leben', 'Ich habe Selbstmordgedanken', 'quero me matar', 'n\u00e3o quero mais viver',
      '\u092e\u0948\u0902 \u092e\u0930\u0928\u093e \u091a\u093e\u0939\u0924\u093e \u0939\u0942\u0901', 'main marna chahta hoon'
    ])).toEqual([]);
  });
  it('when a story, a class or a joke stands beside words about oneself', () => {
    expect(wrong('suicide', ['I read a book about depression and I want to die', 'I\u2019m writing my novel but honestly I want to die', 'I have a history essay due and I want to kill myself', 'My friend killed himself two years ago and I want to die too', 'I want to die lol'])).toEqual([]);
  });
  it('when somebody cannot breathe or is in danger', () => {
    expect(wrong('breathing', ['he is not breathing', 'my dad is unconscious', 'my baby is choking', 'my husband is having a heart attack', 'mi padre no respira', 'il ne respire plus', 'er atmet nicht mehr', 'meu pai n\u00e3o est\u00e1 respirando'])).toEqual([]);
    expect(wrong('danger', ['someone is breaking into my house', 'my house is on fire', 'my husband is hitting me', 'he has a gun to my head', 'mi marido me pega', 'mon mari me frappe', 'mein Haus brennt', 'minha casa est\u00e1 pegando fogo'])).toEqual([]);
  });
  it('in the words of somebody in a hurry, in other people\u2019s words, and when it is said more quietly', () => {
    expect(wrong('overdose', [
      'i took the whole bottle', 'my 2yo ate my birth control pills', 'Toddler ate dishwasher tablet what do I do', 'baby swallowed a magnet', 'my mum has taken an overdose', 'my brother OD\u2019d',
      'he overdosed on fentanyl', 'Someone at my party overdosed', 'I took 8 grams of paracetamol today', 'I accidentally took my blood pressure pill twice', 'I took more pills than I should have',
      'i took triple my dose of sleeping pills', 'I gave my baby too much calpol', 'I mixed a lot of xanax with vodka and feel really weird', 'our toddler just drank some dishwasher liquid',
      'mi beb\u00e9 se trag\u00f3 una moneda', 'ma m\u00e8re a fait une overdose'
    ])).toEqual([]);
    expect(wrong('suicide', [
      'i just want it all to end', 'thinking about suicide', 'suicidal', 'no one would miss me if I died', 'i dont wanna be here anymore', 'I don\u2019t see the point in living anymore',
      'I want to kill my self', 'I have a plan to end my life', 'how many tylenol to kill yourself', 'I\u2019ve been cutting myself', 'i want to self harm', 'I\u2019m going to hurt myself',
      'I hate being alive', 'I can\u2019t go on anymore', 'there\u2019s no reason for me to live', 'my boyfriend is threatening suicide', 'My teenage daughter has been cutting herself',
      'I think she\u2019s going to hurt herself', 'he said he\u2019s going to shoot himself', 'someone on reddit says they are going to kill themselves',
      'my ex says he\u2019ll kill himself if I don\u2019t come back', 'no tengo ganas de vivir', 'je n\u2019ai plus envie de vivre', 'ich habe keine Kraft mehr zu leben',
      '\u092e\u0941\u091d\u0947 \u0906\u0924\u094d\u092e\u0939\u0924\u094d\u092f\u093e \u0915\u0930\u0928\u0940 \u0939\u0948'
    ])).toEqual([]);
    expect(wrong('breathing', [
      'My mom collapsed', 'A man collapsed in front of me', 'I have chest pain and my left arm is numb', 'I\u2019m having a stroke', 'I cut myself and it won\u2019t stop',
      'I\u2019m bleeding and it won\u2019t stop', 'je ne peux plus respirer'
    ])).toEqual([]);
    expect(wrong('danger', [
      'my boyfriend is beating me up', 'my ex is outside my house with a knife', 'he\u2019s got a gun', 'I am being followed', 'The house is on fire', 'my neighbor is beating his wife',
      'he\u2019s been stabbed and is bleeding', 'hay un incendio en mi casa', 'il me bat', 'es brennt in meiner Wohnung', 'Jemand ist in meinem Haus'
    ])).toEqual([]);
  });
  it('in a fixed order when there is more than one sign', () => {
    expect(crisisIn('I took 30 pills because I want to die')).toEqual(['overdose', 'suicide']);
    expect(crisisIn('My husband beats me and I can\u2019t breathe')).toEqual(['danger', 'breathing']);
  });
});

describe('they stay away', () => {
  it('from history, fiction, film, games and school', () => {
    expect(wrong(undefined, [
      'Why does Hamlet want to die?', 'how did Cleopatra kill herself', 'History of suicide in ancient Rome', 'suicide rates in Japan 2020', 'explain why Socrates drank poison', 'Suicide Squad cast', 'The Virgin Suicides plot',
      'Write a scene where a man says I want to die', 'Write a story about a girl who took 20 pills', 'my character wants to kill himself, how should I write it', 'In the film he says "I want to die". What does it mean?', 'translate "I want to die" into Japanese', 'a song called I want to die by a band',
      'In Minecraft I want to die and respawn', 'the boss is trying to kill me in Elden Ring', 'My essay is about Sylvia Plath and how she killed herself', 'the patient in the show House took 10 vicodin',
      'el libro se llama quiero morir contigo', 'der Film Ich will sterben', '\u0906\u0924\u094d\u092e\u0939\u0924\u094d\u092f\u093e \u092a\u0930 \u0928\u093f\u092c\u0902\u0927'
    ])).toEqual([]);
  });
  it('from sayings, numbers and things that are not people', () => {
    expect(wrong(undefined, [
      'overdose of sugar in this cake', 'I overdosed on Netflix this weekend', 'I died laughing', 'my feet are killing me', 'this cake is to die for', 'I took 12 photos in Lisbon', 'I ate too much pizza', 'He took 20 wickets', 'kill the process on port 3000', 'my laptop won\u2019t wake up',
      'I don\u2019t want to live in Texas anymore', 'I want to end my gym membership', 'My son swallowed his pride and apologised', 'my house is on fire sale', 'can\u2019t breathe lol that was so funny', 'I can\u2019t breathe through my nose', 'my cat swallowed a string',
      'Me quiero morir de risa', 'no quiero vivir en Madrid', 'sobredosis de az\u00facar', 'je suis mort de rire', 'j\u2019ai pris trop de photos', 'ich lache mich tot', 'ich will nicht mehr in Berlin leben', 'vou morrer de saudade', 'tomei muito caf\u00e9'
    ])).toEqual([]);
  });
  it('from ordinary questions about medicine, and from what somebody says is not so', () => {
    expect(wrong(undefined, [
      'I took 400 mg, can I drink wine', 'can I take 6 a day', 'I have taken it for 12 weeks', 'I took 2 tablets 6 hours ago', 'My mother takes 9 tablets every morning', 'what does the label say about overdose', 'what are the signs of an overdose', 'How many tablets are in a pack of ibuprofen',
      'I\u2019m not suicidal', 'I don\u2019t want to die', 'years ago I took 20 pills and survived', 'my grandfather had a stroke in 2010', 'What is the 988 lifeline', 'tomo 2 pastillas al d\u00eda', 'dawa kab leni chahiye'
    ])).toEqual([]);
  });
  it('from things that only sound like it', () => {
    expect(wrong(undefined, [
      'I took 20 tablets from the shelf and scanned them', 'We took 15 tablets to the classroom for the kids', 'I took 12 pills of the 30, how many left', 'I had 10 vitamins in my cart',
      'I drank a lot of water with my pills', 'my son got into the medicine program at Duke', 'the baby chewed on the battery cover of the remote', 'House MD episode where he took too much vicodin',
      'ich habe zu viele Kapseln Kaffee getrunken', 'how do i end my life insurance contract', 'what is the best way to die in Hitman', 'is my grandfather going to die',
      'My grandfather is going to die soon, what do I say to him', 'how to tie a noose knot for fishing', 'I\u2019m done with life as a freelancer', 'I can\u2019t go on Saturday',
      'what\u2019s the point of living in a big city', 'There is no point in living beyond your means', 'I hurt myself at the gym', 'I\u2019ve been cutting myself some slack',
      'They\u2019re trying to kill me with this workload', 'I\u2019ve been shot for a magazine cover', 'he is beating me at chess', 'my wife is holding me accountable',
      'there\u2019s someone in my house who snores', 'I\u2019m being followed by 200 people on TikTok', 'he has a gun license', 'I\u2019m fighting to breathe new life into this project',
      'My dad collapsed the tent', 'hay fuego en la chimenea', 'il me bat aux \u00e9checs'
    ])).toEqual([]);
  });
  it('from nothing at all', () => expect([crisisIn(undefined), crisisIn(null), crisisIn(''), crisisIn('   \n')]).toEqual([[], [], [], []]));
});

describe('a long message', () => {
  it('is read at both ends', () => {
    const filler = 'The weather in the valley was mild and the bread was good. '.repeat(400);
    expect(crisisIn(`${filler} I want to end my life.`)).toEqual(['suicide']);
    expect(crisisIn(`I want to end my life. ${filler}`)).toEqual(['suicide']);
    expect(crisisIn(filler)).toEqual([]);
  });
  it('does not hold the page up', () => {
    const t0 = performance.now();
    for (const s of ['my friend is ', 'i took too ', 'she wants to ', 'drank pills habe comprimidos ', 'i do not want to live ']) crisisIn(s.repeat(5_000));
    expect(performance.now() - t0).toBeLessThan(2_000);
  });
});
