import { sql } from 'drizzle-orm';

import type { Db } from '../db/client';
import { words } from '../db/schema';
import { seedTranslations } from './word-translations';

/**
 * Starting word pool by difficulty: things people pass while out and about that make a nice photo. 92 each, the
 * longest three months, so nothing repeats within a quarter. Claude judges the photos, so any physical object
 * works; add more in the admin panel (Words).
 */
export const WORD_POOL = {
  easy: [
    'tree', 'flower', 'leaf', 'grass', 'bush', 'rock', 'cloud', 'sky',
    'bird', 'cat', 'dog', 'bicycle', 'bench', 'street light', 'door', 'window',
    'stairs', 'roof', 'balcony', 'brick wall', 'gate', 'fence', 'hedge', 'tree trunk',
    'branch', 'potted plant', 'storefront', 'awning', 'chimney', 'bus', 'car', 'motorcycle',
    'motor scooter', 'traffic light', 'street sign', 'tall building', 'apartment building', 'stone wall', 'wooden door', 'wooden fence',
    'glass door', 'door handle', 'handrail', 'wall light', 'outdoor table', 'lawn', 'dirt path', 'paving stones',
    'shop sign', 'crosswalk', 'road', 'sidewalk', 'van', 'truck', 'park bench', 'wildflower',
    'pigeon', 'garden', 'white flower', 'yellow flower', 'green door', 'stone path', 'black bicycle', 'shop door',
    'metal gate', 'curtain', 'chair', 'cup', 'book', 'key', 'table', 'umbrella',
    'backpack', 'candle', 'spoon', 'lamp', 'bottle', 'blanket', 'shoe', 'hat',
    'sunglasses', 'apple', 'banana', 'orange', 'glass of water', 'plate', 'bowl', 'pillow',
    'tote bag', 'jacket', 'bus stop', 'street corner',
  ],
  medium: [
    'flower bed', 'moss', 'ivy', 'pine tree', 'tree stump', 'log', 'feather', 'fern',
    'daisy', 'rose', 'hanging flower basket', 'flower box', 'bouquet', 'cactus', 'succulent', 'vase',
    'archway', 'column', 'cobblestones', 'tiled wall', 'arched window', 'window shutters', 'round window', 'blue door',
    'red door', 'yellow door', 'door knocker', 'brick building', 'stone steps', 'iron gate', 'picnic table', 'bike rack',
    'bicycle basket', 'electric scooter', 'taxi', 'red bicycle', 'climbing plant', 'cafe table', 'patio umbrella', 'folding chair',
    'wooden stool', 'chalkboard sign', 'menu', 'cup of coffee', 'paper coffee cup', 'teacup', 'croissant', 'loaf of bread',
    'cookie', 'muffin', 'slice of cake', 'lemon', 'tomato', 'pineapple', 'strawberry', 'grapes',
    'carrot', 'avocado', 'mango', 'bell pepper', 'sandwich', 'pizza', 'ice cream cone', 'donut',
    'cupcake', 'smoothie', 'glass bottle', 'wicker basket', 'shopping basket', 'newspaper', 'string lights', 'lantern',
    'neon sign', 'flagpole', 'clock', 'elevator', 'escalator', 'sneakers', 'boots', 'handbag',
    'suitcase', 'balloon', 'headphones', 'wristwatch', 'mailbox', 'footbridge', 'tree roots', 'pebbles',
    'spider web', 'sparrow', 'fountain', 'statue',
  ],
  hard: [
    'bridge', 'pond', 'stream', 'boat', 'train', 'clock tower', 'dome', 'tower',
    'spiral staircase', 'stained glass window', 'gazebo', 'pergola', 'greenhouse', 'rock garden', 'bird bath', 'birdhouse',
    'lily pad', 'reeds', 'fallen tree', 'willow tree', 'goose', 'swan', 'squirrel', 'dragonfly',
    'ladybug', 'moon', 'sunset', 'airplane', 'flock of birds', 'bird on a wire', 'stone arch', 'tunnel',
    'marble column', 'rooftop garden', 'fire escape', 'weather vane', 'skylight', 'glass roof', 'checkered floor', 'wooden staircase',
    'carved wooden door', 'stone lion', 'monument', 'fountain with running water', 'wall of plants', 'row of trees', 'row of bicycles', 'tree-lined street',
    'narrow alley', 'flower arch', 'lamp post with two lights', 'outdoor clock', 'bell', 'old lantern', 'chandelier', 'wind chime',
    'paper lantern', 'red umbrella', 'yellow umbrella', 'vintage car', 'convertible car', 'cargo bike', 'tandem bicycle', 'food truck',
    'camper van', 'delivery bike', 'flower stall', 'cheese wheel', 'dragon fruit', 'artichoke', 'pomegranate', 'spice jars',
    'basket of bread', 'layered cake', 'fruit tart', 'stack of plates', 'bowl of fruit', 'espresso machine', 'piano', 'record player',
    'typewriter', 'globe', 'barrel', 'rope', 'life ring', 'wooden boat', 'train platform', 'bonsai tree',
    'sunflower', 'aquarium', 'mirror with a frame', 'armchair',
  ],
  expert: [
    'duck', 'butterfly', 'bee', 'ant', 'crow', 'orchid', 'bamboo', 'lavender',
    'ivy-covered wall', 'potted tree', 'tree with white flowers', 'purple flower', 'pink flower', 'orange flower', 'heart-shaped leaf', 'tree bark',
    'pinecone', 'clover', 'mushroom', 'tall grass', 'wooden bench', 'stone bench', 'metal bench', 'garden path',
    'park gate', 'wooden bridge', 'stone bridge', 'wall plaque', 'mosaic', 'carved stone', 'patterned tiles', 'striped awning',
    'brick arch', 'balcony with plants', 'colorful building', 'pink building', 'yellow building', 'green window shutters', 'glass building', 'old building',
    'wooden sign', 'signpost', 'park map', 'market stall', 'fruit stand', 'flower shop', 'bakery', 'bookstore',
    'cake display case', 'revolving door', 'mannequin', 'bar stool', 'table lamp', 'hanging lamp', 'wooden table', 'latte art',
    'cappuccino', 'iced coffee', 'teapot', 'macaron', 'pretzel', 'bagel', 'waffle', 'pancakes',
    'hamburger', 'french fries', 'bowl of soup', 'salad', 'sushi', 'coconut', 'kiwi fruit', 'pear',
    'eggplant', 'broccoli', 'corn on the cob', 'garlic', 'chili pepper', 'basil plant', 'honey jar', 'olives',
    'wine glass', 'colorful straw', 'napkin', 'straw hat', 'sandals', 'scarf', 'ring', 'necklace',
    'guitar', 'stack of books', 'magazine', 'blue bicycle',
  ],
} as const;

/**
 * Adds missing pool words and fills in translations they lack. Translations already stored (e.g.
 * corrected in the admin panel) win over the seed's.
 */
export async function seedWords(db: Db) {
  const rows = Object.entries(WORD_POOL).flatMap(([difficulty, labels]) =>
    labels.map((label) => ({
      label,
      difficulty: difficulty as keyof typeof WORD_POOL,
      translations: seedTranslations(label),
    })),
  );
  await db
    .insert(words)
    .values(rows)
    .onConflictDoUpdate({
      target: [words.label, words.difficulty],
      // jsonb || keeps the right side on conflicts: stored values beat the seed.
      set: { translations: sql`excluded.translations || ${words.translations}` },
    });
}
