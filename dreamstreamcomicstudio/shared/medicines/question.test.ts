// What a chat is called when its first question is about a medicine or an illness: never the medicine, never the illness.
import { describe, expect, it } from 'vitest';
import { privateTitle } from './question.js';

describe('a name for a chat that gives nothing away', () => {
  it.each(['Can I take sertraline with alcohol?', 'side effects of the metformin my doctor gave me', 'is 400 mg every 6 hours ok', 'my medicines, side by side: do they interact'])('%s', (t) => expect(privateTitle(t)).toBe('Medicine question'));
  it.each(['I have been diagnosed with HIV, what now', 'am I depressed', 'I want to end my life', 'my daughter swallowed some pills'])('%s', (t) => expect(privateTitle(t)).toBe('Health question'));
  it.each([
    '\u00bfPuedo tomar ibuprofeno con alcohol?', 'mis pastillas para la tensi\u00f3n', 'puis-je prendre du doliprane avec de l\u2019alcool', 'mes m\u00e9dicaments', 'Nebenwirkungen von diesen Tabletten', 'meine Medikamente', 'posso misturar esses comprimidos com \u00e1lcool', 'meus rem\u00e9dios',
    '\u0915\u094d\u092f\u093e \u092e\u0948\u0902 \u092a\u0948\u0930\u093e\u0938\u093f\u091f\u093e\u092e\u094b\u0932 \u0932\u0947 \u0938\u0915\u0924\u093e \u0939\u0942\u0901', '\u092f\u0939 \u0926\u0935\u093e \u0936\u0930\u093e\u092c \u0915\u0947 \u0938\u093e\u0925'
  ])('in another language: %s', (t) => expect(privateTitle(t)).toBe('Medicine question'));
  it.each([
    'Tengo c\u00e1ncer, \u00bfy ahora qu\u00e9?', 'mi hija est\u00e1 embarazada', 'j\u2019ai une d\u00e9pression', 'je suis enceinte', 'ich habe Depressionen', 'meine Mutter hat Krebs', 'estou gr\u00e1vida', 'meu pai tem diabetes', 'quiero morir', 'ich will nicht mehr leben',
    '\u092e\u0941\u091d\u0947 \u0921\u093f\u092a\u094d\u0930\u0947\u0936\u0928 \u0939\u0948', 'how do I talk to teenagers about suicide'
  ])('in another language: %s', (t) => expect(privateTitle(t)).toBe('Health question'));
  it.each([
    'receta de pastillas de caf\u00e9', 'pastillas de freno para mi coche', 'Kaffeekapseln im Angebot', 'horoscope for cancer, my sign', 'Hor\u00f3scopo de c\u00e1ncer, mi signo', 'overdose of sugar in this cake', 'Suicide Squad cast', 'I took 12 photos in Lisbon', 'mein Hund frisst nicht', 'recettes avec du riz', '\u092e\u0941\u091d\u0947 \u092d\u0942\u0916 \u0932\u0917\u0940 \u0939\u0948'
  ])('leaves alone in another language: %s', (t) => expect(privateTitle(t)).toBeUndefined());
  it.each([
    'my husband has Alzheimer\u2019s', 'I have ADHD, how do I focus', 'Mi marido tiene Alzheimer', 'tengo una infecci\u00f3n de transmisi\u00f3n sexual',
    'tengo la tensi\u00f3n alta, \u00bfqu\u00e9 puedo comer?', 'on m\u2019a diagnostiqu\u00e9 un cancer du sein', 'ma m\u00e8re a la maladie d\u2019Alzheimer', 'mein Vater hat Alzheimer',
    'fui diagnosticada com c\u00e2ncer de mama', 'tive um aborto', 'EU TENHO C\u00c2NCER',
    '\u092e\u0941\u091d\u0947 \u0936\u0941\u0917\u0930 \u0915\u0940 \u092c\u0940\u092e\u093e\u0930\u0940 \u0939\u0948', 'main pregnant hoon'
  ])('one\u2019s own or a relative\u2019s: %s', (t) => expect(privateTitle(t)).toBe('Health question'));
  it('hides the pill that is taken in French too', () => expect(privateTitle('je prends la pilule, est-ce que je peux boire')).toBe('Medicine question'));
  it.each([
    'main causes of the Great Depression', 'EU cancer policy 2026', 'MA cancer center jobs', 'Meine Firma sucht einen Entwickler', 'mein Bruder ist Lehrer',
    'a depress\u00e3o econ\u00f4mica e minha tese', 'los s\u00edntomas de una bater\u00eda mala en mi coche', 'meine Tablette f\u00fcr die Sp\u00fclmaschine'
  ])('is not misled by a word that means something else in English or German: %s', (t) => expect(privateTitle(t)).toBeUndefined());
  it.each(['What to cook tonight', 'Tylenol recall this year', 'Lisbon in May', 'Plan the cancer research fundraiser', 'pfizer share price', 'Great Depression causes'])('leaves alone: %s', (t) => expect(privateTitle(t)).toBeUndefined());
});
