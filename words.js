// Word bank: 6 groups x 3 levels x 12 words. Christmas words are left out on
// purpose, because they come up all day without anyone trying.
export const WORDS = {
  classics: { label: 'Family Classics', adult: false, blurb: 'Everyday words that fit anywhere',
    easy:   ['ladder','umbrella','sandwich','pillow','bicycle','puddle','toaster','sausage','bucket','pancake','scissors','doorbell'],
    medium: ['passport','thunder','lasagne','dentist','motorway','wardrobe','avocado','receipt','broccoli','calendar','battery','parachute'],
    hard:   ['thermostat','colander','wheelbarrow','encyclopedia','mortgage','spreadsheet','horoscope','sunscreen','lawnmower','crossword','chiropractor','voicemail'] },
  funny: { label: 'Funny', adult: false, blurb: 'Hard to say with a straight face',
    easy:   ['wobbly','burp','giggle','noodle','pickle','jelly','sneeze','tickle','bogey','slipper','smelly','bum'],
    medium: ['underpants','moustache','nostril','waddle','gibberish','spatula','hiccups','belly button','squelch','goblin','armpit','flamingo'],
    hard:   ['shenanigans','bamboozle','hullabaloo','discombobulated','gobbledygook','codswallop','skedaddle','nincompoop','balderdash','poppycock','kerfuffle','brouhaha'] },
  fancy: { label: 'Fancy Words', adult: false, blurb: 'Talk them into a word they never use',
    easy:   ['fabulous','gorgeous','marvellous','delightful','ridiculous','tremendous','fascinating','magnificent','elegant','hilarious','outrageous','spectacular'],
    medium: ['ludicrous','conundrum','flabbergasted','nonchalant','preposterous','meticulous','catastrophe','dilemma','exquisite','gallivanting','splendid','peculiar'],
    hard:   ['serendipity','quixotic','ubiquitous','cantankerous','juxtaposition','onomatopoeia','lackadaisical','ostentatious','curmudgeon','pernickety','gregarious','melancholy'] },
  objects: { label: 'Odd Objects', adult: false, blurb: 'Things nobody mentions at Christmas',
    easy:   ['cactus','lighthouse','rocket','trumpet','volcano','tractor','igloo','castle','robot','kite','anchor','compass'],
    medium: ['submarine','accordion','telescope','hammock','chandelier','trampoline','gnome','harpoon','catapult','unicycle','bagpipes','periscope'],
    hard:   ['sundial','metronome','abacus','stethoscope','kaleidoscope','hovercraft','gramophone','monocle','typewriter','zeppelin','trebuchet','lava lamp'] },
  animals: { label: 'Animals', adult: false, blurb: 'Easy to medium, sneaky hard ones',
    easy:   ['penguin','giraffe','hedgehog','octopus','kangaroo','zebra','squirrel','dolphin','hamster','tortoise','parrot','owl'],
    medium: ['platypus','walrus','chameleon','armadillo','pelican','porcupine','jellyfish','badger','lobster','gorilla','otter','sloth'],
    hard:   ['axolotl','narwhal','wombat','pangolin','capybara','meerkat','aardvark','iguana','manatee','wildebeest','anteater','salamander'] },
  cheeky: { label: 'Cheeky', adult: true, blurb: 'Mildly rude. Only dealt between two 18+ players',
    easy:   ['hangover','tipsy','flirt','knickers','snog','wedgie','crush','hottie','booze','sexy','cleavage','dumped'],
    medium: ['lingerie','bedroom eyes','cougar','toyboy','thong','frisky','smooch','beer goggles','love bite','streaking','booty call','sugar daddy'],
    hard:   ['skinny dipping','walk of shame','nipple','handcuffs','strip poker','one night stand','lap dance','bikini wax','chat-up line','playboy','hot tub','hen party'] },
};
export const LEVELS = ['easy', 'medium', 'hard'];
export const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', mixed: 'Mixed', default: 'Default' };
export const MAX_CALLOUTS = 3;
export const WORDS_PER_CARD = 1; // one live word; a correct call-out deals a fresh one
