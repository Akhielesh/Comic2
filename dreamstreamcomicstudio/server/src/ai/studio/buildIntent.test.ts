// What counts as asking for a page, a game or an app. The lists are real ways to say it: add the one that was read
// wrong before changing a pattern.
import { describe, expect, it } from 'vitest';
import { asksForAnother, asksToGoBack, isAppIntent, isWebsiteIntent, wantsOutsideScript } from './buildIntent.js';

const kind = (text: string): string => (isAppIntent(text) ? 'app' : isWebsiteIntent(text) ? 'page' : 'neither');
const lines = (list: string): string[] => list.trim().split('\n').map((l) => l.trim());

describe('asks for something to build', () => {
  it.each(lines(`
    build me a website for a bakery
    can you make me a landing page?
    turn this CV into a website: ten years of baking.
    A landing page for a yoga studio in Lisbon
    creat a webiste for my dog walking
    don't ask questions, just build me a website
    I don't know how to code, can you build me a website for my salon?
    I know nothing about design. Make me a homepage
    set up a website for my shop
    I have an idea: build a website for people who swap plants
    I need a website
    I'd like a landing page for my podcast
    id like a site for my band
    can I get a website for my barber shop
    could u make a one page site for our wedding
    help me make a website for my nonprofit
    let's build a landing page
    I want to build a website for my photography
    my sister needs a website for her nail studio
    make a website, dark, with big type
    website for my bakery, warm colours, please build it: make a landing page
    how about a landing page for the bake sale?
    design a homepage for a law firm
    please create a simple web page about tides
    make a page that explains how vaccines work
    recreate a 90s style website
    build me a website from scratch
    make a personal portfolio for a tattoo artist
    build an online store for my candles
    build me an ecommerce store
    make me a to-do list website
    make a blog
    build a blog for my travels
    set up a small personal blog
    make a page about black holes
    website for my nail salon
    landing page for my startup
    online store for my candles, dark and calm
    create a clone of the spotify home page
    create an e commerce store for sneakers
    make a travel blog
    design a food blog about street food
    website for a cleaning company
    landing page for my app that is out next week
    create a page about my grandfather
    i want website for my shop
    I run a small bakery and I need a website where people can see the menu
    build me the best portfolio website ever
    please create a responsive website for a gym
    can we make a website for my grandma's cookies
    put this into a website
    convert my resume to a website
    make a website selling handmade soap
    design a website mockup for a hotel
    build me a website "like a magazine"
    Crea una página web para mi restaurante
    hazme una web para mi negocio
    quiero una página web para mi tienda
    créer un site web
    crée-moi un site pour ma boulangerie
    je voudrais un site internet pour mon salon
    erstelle eine Webseite
    Kannst du mir eine Webseite für meine Bäckerei erstellen?
    ich brauche eine Homepage für meinen Verein
    cria um site para a minha loja
    preciso de um site para minha empresa
    fammi un sito per il mio ristorante
    vorrei un sito web per la mia palestra
    mujhe ek website banao
    ek website bana do meri dukaan ke liye
    mere business ke liye website banani hai
    mujhe ek website chahiye
  `))('a page: %s', (text) => expect(kind(text)).toBe('page'));

  it.each(lines(`
    build me a website to play the snake game but in the desert
    bild ema ticktac toe game with full logic
    createa tictac toe game with a bot inside
    write me acode to play the game pacman
    Write the complete code for a Pac-Man game, including all rules and animations.
    give ema html code single file calcualtor
    can u build me a minimal design login itnerface dashboard just a mockup
    make a pomodoro app
    Make me tetris
    give me an html version
    can u generate this and give me the .html file
    code me a 3d racing game
    make a snake game
    make a snake game with powerups and boss levels
    build a game where I dodge meteors
    make a game my kids can play
    create a two player pong
    let's make a platformer
    vibe code a space shooter
    program a chess game with a good AI
    gimme a flappy bird clone
    make me an app that splits the bill
    build a tip calculator
    I want an app to track my plants
    I'd love a typing test
    make me a habit tracker
    build a password generator
    make a unit converter
    make a drum machine
    make a kanban board
    make a timer for my workouts
    an interactive page that explains black holes
    a visualisation of the solar system I can fly through
    a music visualiser
    an animated birthday card for my sister
    make an interactive story about a lighthouse
    show me something: make a 3d globe that spins
    build a 3D solar system
    create a particle effect that follows the mouse
    make a page with particles: build an interactive demo of gravity
    make a simulator of traffic
    make a flocking simulation
    an interactive explainer on how engines work
    mock up a mobile banking app
    make a mockup of a banking app
    make a game from scratch where balls react to the mouse
    make a game I can play on my iphone
    make a game in one html file
    turn this story into a game
    make me a game, no questions
    I can't code. Make me a memory game
    build a clone of tetris
    make a zombie shooter
    build a minecraft style game
    make a game out of this
    build a piano I can play in the browser
    make a generative art toy I can click
    make snake with walls
    build something: a snake game
    create something fun: an interactive galaxy I can explore
    surprise me with a game
    make a cool particle animation
    make an aim trainer
    what I want is simple; make a quiz app
    hazme un juego de la serpiente
    crea un juego de memoria
    quiero una app para dividir la cuenta
    fais-moi un jeu de voiture
    crée une application pour suivre mes dépenses
    mach mir ein Spiel mit Dinosauriern
    programmiere ein Schlangenspiel
    ich möchte einen Taschenrechner
    faz um jogo da cobrinha
    crie um aplicativo de tarefas
    creami un gioco di memoria
    crea una calcolatrice
    ek snake game bana do
    mere liye ek game banao
    build a to-do app
    create a to-do list app
    build a to do app
    make a tool to compress images
    build me a small web tool that turns text into a palette
    tetris in html
    simple snake game in plain javascript
    build a clone of the notes app
    build me a to-do tracker
  `))('something to play or use: %s', (text) => expect(kind(text)).toBe('app'));

  it.each(lines(`
    how do I build a website?
    how much does it cost to build a website
    review my website
    write a headline for my landing page
    what is the best chess app
    make a game plan for my week
    create an app icon
    write a python game
    build me a simple React counter app
    make an iOS app
    I need an app to edit videos, what do you recommend?
    explain the code of this game
    make me a shopping list
    what is the weather like
    Make a slide deck to pitch my app
    make slides to present our new game
    make a presentation to sell our website redesign to the board
    Make me a study plan to learn chess
    make a plan to market my app
    make a flyer to advertise our website
    make a video to promote our app
    make a to-do list to launch my website
    change the time to match the game
    put together a travel plan to watch the game
    I tried to launch the app and it crashed
    I can't start the game, it says missing DLL
    Translate to Spanish: I need a website for my shop
    create an app password for Gmail
    write a game recap of last night's Lakers game
    write website terms and conditions
    make a launch checklist for my app
    create a sitemap
    write an app privacy policy
    draw an app architecture diagram
    write game dialogue for the villain
    write a game trailer script
    write a launch email for my app
    give me a chess hint
    Make a visual representation of the water cycle
    Create a representation of my org structure
    I need a calculation of the area of a circle with radius 4
    make a quick calculation: 340 * 12
    Transfer my contacts to my new website
    I make games for a living
    companies that build apps for hospitals
    people who want a website often wait too long
    if I build a website, do I need a domain
    should I make an app or a website
    can I make a website for free
    do you make websites?
    is it hard to make a game
    I tried to build a website but gave up
    I'm learning to build a website
    don't make a website yet
    write the plan without building a website
    I never want a website again
    I want to build a website for my shop. What do I need?
    we are going to build an app, how long does it take?
    a website I visited asked for my password
    a game I played as a kid had dragons in it
    a good website for cheap flights?
    I need a good app for budgeting
    give me some games to play with kids
    recommend a game for two
    make a drinking game for my birthday
    make up a game to play in the car
    what games can I make with cards
    who created the game of chess
    when did they launch the app
    write an essay comparing websites and apps
    write a blog post about websites
    write a review of the new Zelda game
    make a logo for my app
    make a poster for our game night
    create an instagram post for my website
    create a username for a game
    write unit tests for my javascript game
    convert this html file to pdf
    generate a pdf from this html page
    make sure my app works offline
    make a snake
    create a picture of a chess board
    make a chart of my sales
    make a map of Rome
    make me a quiz about world capitals
    make flashcards for biology
    create a comic page with three panels
    make a colouring page for kids
    write a page about my childhood
    write a blog about my trip
    create a blog about the benefits of yoga
    make a blog post about bread
    make a comic page about dragons
    make a colouring page about dinosaurs
    what do I need to do to list my shop
    fix my game in javascript
    explain tetris in html
    I need a tool to edit videos
    write a tool description
    how do I make a blog
    is there a website for cheap flights?
    website about page needs a rewrite
    website for learning Spanish
    website for free images
    online store for shoes near me
    landing page for my startup is not converting, any tips
    create a page about bees for my report in Word
    make a banner for my travel blog
    make a page break in word
    set a timer for ten minutes
    play chess with me
    show me the news about game studios
    who won the game last night
    summarise https://example.com/website for me
    create a website budget
    make a website hosting comparison
    write a job ad for an app developer
    create an unreal engine game
    I am a programmer making a game
    hire a programmer for my game
    make a paper snake
    make a wooden chess set
    I need games for my nephew
    find a website that sells vinyl
    create a bug report for the app
    what is the taxi fare calculator
    make a roblox game
    build a website with Django
    create a game in unity
    make a budget in excel for my app
    I need a game for my PS5
    turn on notifications for the app
    cómo hacer una página web
    comment créer un site web
    wie kann ich eine Webseite erstellen
    como criar um site
    come creare un sito web
    website kaise banaye
    quiero jugar un juego
    make a 3D model of a chess piece
    build me a 3d car
    make an interactive 3D model of an engine
    crea un logo para mi app
    hazme un resumen del juego
    crea una lista de juegos
    écris un article sur les jeux
    erstelle ein Passwort für die App
    Schreibe eine E-Mail zur Webseite
    Schreibe einen Text zur App
    mach mir ein Beispiel
    faz uma lista de jogos
    fammi un esempio di gioco
    j'ai fait un site web
  `))('neither: %s', (text) => expect(kind(text)).toBe('neither'));

  it('reads the instruction, not the words that came with it', () => {
    const mail = 'Hi Sam, we need a new website for the bakery by May. Can you build a landing page first?';
    expect(kind(`Summarise this email: ${mail}`)).toBe('neither');
    expect(kind(`Reply to this:\n\n${mail}`)).toBe('neither');
    expect(kind('How do you say "build me a website" in French')).toBe('neither');
    expect(kind('why does this fail\n```\nmake a game with a website\n```')).toBe('neither');
    // At either end of a long paste.
    const cv = 'I worked in a kitchen for ten years and led a team of six. '.repeat(120);
    expect(kind(`${cv}\n\nmake a website from this`)).toBe('page');
    expect(kind(`make a website from this:\n\n${cv}`)).toBe('page');
  });
});

describe('with a page in the chat', () => {
  it.each(lines(`
    now build me a snake game
    make a tetris game
    build me a calculator
    make tetris
    make another website for my brother
    create a new landing page for the summer sale
    a second game please: make a pong game
    make a new game, that one is broken
    turn this CV into a website
    hazme otro juego
    erstelle eine neue Webseite
    ek aur game bana do
    now make a blog
    make a tool to pick colours
    make a landing page for my app
    build a website for my app
    now make a website for my game
    make a website for my bakery, put a menu on every page
    create a second website with a map on the page
    make a quiz app with a timer on every page
    make a tower defense game with new enemies for each level
    build a game with a boss in every level
  `))('one more: %s', (text) => expect(asksForAnother(text)).toBe(true));

  it.each([
    'Great work on this.\n\nGame 2: make me a snake game with a boss on every level',
    'Build on this:\n\nApp idea: make me a quiz app with a timer on every page',
    'No more changes on this\nWebsite next: build me a website for my bakery with a menu on every page'
  ])('one more, and no place is read across the end of a line: %j', (text) => expect(asksForAnother(text)).toBe(true));

  it.each(lines(`
    make this a two-player game
    make it a harder game
    turn this into a mobile app
    turn the game into a 3d game
    make it look like a real website
    I get an error when I start the game
    Make a new landing page section for prices
    make the game harder
    make the website darker
    build my website again but in green
    the game does not work
    make the snake faster
    add a contact form
    make a login page for the site
    create a high score list
    make a start screen
    make the header blue
    thanks
    I want a timer in the game
    create a timer for each level
    make a calculator on the site
    make a login form on the page
    make a page counter in this app
    in the game, I want a shop
    I want a calculator on the site that adds the tax
    hazlo más difícil
    mach das Spiel schneller
  `))('a change: %s', (text) => expect(asksForAnother(text)).toBe(false));
});

describe('going back', () => {
  it.each(lines(`
    undo
    undo that
    please undo the last change
    no, go back
    go back to the previous version
    can you revert that
    put it back the way it was
    I liked the old version better
    bring the earlier one back
    that's worse, undo it
    undo that and make the title red
    revert to the old design
    bring back the old version
    put it back to how it was
    roll back to the version before please
    can we go back to how it looked before
    I think we should switch back to the previous design
    undo the last two changes
    if you can, undo that
    undo that, the first level is too hard
    I liked the old one more
    it was better before, like it was before the colours
    undo my last request
    undo the changes you made
    revert it back
    revert changes
    undo it all
    go back two versions
    go back to the version before that
    go back to the version with the red background
    go back to before you added the music
    this is worse, go back to what we had
    it was better when it was blue, go back
    switch back
    switch back to the old one
    bring back the old version with the green header
    I liked it better before
    make it the way it was
    I don't like it. The colours are off. Undo that.
    i hate this can you undo it
    this is terrible - undo it
    use the old version for now
    the colours on this site are ugly, go back to the old site
  `))('to the one before: %s', (text) => expect(asksToGoBack(text)).toBe('before'));
  it.each(['go back to the first one', 'the original version was better', 'I want the first design back', 'undo it, the first one was better', 'use the original look', 'go back to version 1', 'restore the original', 'can you switch back to the first version', 'I want version 1 back', 'the original was better'])('to the first: %s', (text) => expect(asksToGoBack(text)).toBe('first'));
  it.each(lines(`
    add an undo button
    make the back button bigger
    when I press Esc, go back to the menu
    go back to the menu when the game ends
    add a restart button
    make the background green
    the first level is too hard
    I want the snake to come back on the other side
    give the player his lives back after a level
    bring back the menu when I press escape
    want the paddle to spring back
    undo the move when I press Z
    I want a button to go back
    put the score at the back
    can you turn the sound back on after pause
    get the ball back to the center after a goal
    switch the colours back to black and white
    change it back to blue
    restore the health when he eats an apple
    I want my old high score back
    use the original look of Nokia snake
    when the ball leaves the screen, bring it back
    if the player falls, put it back
    when I press Esc, go back
    add a button that goes back to the previous page
    make the first version better
    I want the first one to be red
    use the first one as the background
    show me the first one hundred numbers
    I want the page to show how it was made
    I want to show how it was before the flood
    show how it was before and after the renovation
    make the original price look better
    the second level is fine but the first one should be better
    after the last question, return to the first page
    on click, go back to the previous page
    add a button to switch back to the original layout
    add buttons for clear, undo, save
    add undo, redo
    restore the ship to full health
  `))('not: %s', (text) => expect(asksToGoBack(text)).toBeNull());
});

describe('a script from elsewhere', () => {
  it.each(lines(`
    How do I use Chart.js from a CDN? Give me a full example
    Show me html, css and js in three separate files
    Add Google Analytics to my site
    make a landing page with bootstrap
    a bar chart page using d3
    make a website with jquery
    build me a site in React
    make a jinja template for the invoice page
    make a page and put the code in script.js
    use a library for the animations
    add the Meta pixel to my page
  `))('is wanted: %s', (text) => expect(wantsOutsideScript(text)).toBe(true));
  it.each(lines(`
    build me a website for a bakery
    make a website for our town library
    make a game where balls react to the mouse
    a landing page with a stripe pattern
    make a 3d scene with three.js
    make a snake game in one file
    a site for my moustache oil
  `))('is not: %s', (text) => expect(wantsOutsideScript(text)).toBe(false));
});

describe('text made to be slow', () => {
  const PIECES = [
    'make ', 'build a a a a a a ', 'make a make a ', 'turn this into ', 'make into a ', 'put back ', 'crea un un un un ', 'un un un un un ', 'eine webseite ', 'mujhe ek website ', 'website x ', 'game x ', 'better ', 'can i get ', 'my shop needs ',
    'interactive a a a ', 'animated x y z ', 'play ', 'write code ', 'html ', 'import ', 'hazme ', 'undo ,', 'first one ', 'separate a ', "'", '"', '```', '\n', ' ', 'a'
  ];
  it.each([
    ['isWebsiteIntent', isWebsiteIntent],
    ['isAppIntent', isAppIntent],
    ['asksForAnother', asksForAnother],
    ['asksToGoBack', asksToGoBack],
    ['wantsOutsideScript', wantsOutsideScript]
  ] as [string, (text: string) => unknown][])('%s reads 200 KB of anything in under 200 ms', (_name, read) => {
    for (const piece of PIECES) {
      const text = piece.repeat(Math.ceil(200_000 / piece.length)).slice(0, 200_000);
      // The best of three, each a new text: another program on the machine is not what is measured.
      const took = Math.min(...['.', '!', '?'].map((end) => {
        const from = performance.now();
        read(text + end);
        return performance.now() - from;
      }));
      expect([piece, took < 200]).toEqual([piece, true]);
    }
  });
});
