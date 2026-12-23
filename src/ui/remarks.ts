/**
 * What the adjuster writes under a line of the bill, and under a price on the tour. The ledger of the simulation knows one remark per thing, and most things have none: here is the rest.
 * Chosen by the run itself, so the same crash always reads the same on paper, in the picture and on the tour, and the next one differently.
 * Comes with the game, not with the opening screen (see `adjuster` in invoice.ts): nobody has a bill before that.
 * Tone: an insurance company that has seen everything. Nobody is hurt, the city was evacuated. At most 44 letters, or the paper breaks the line.
 */
import type { LedgerItem } from '../types.ts';
import { adjuster } from './invoice.ts';

/** The lines every bill has. The first one is the one of the simulation. */
const ALWAYS: Record<string, readonly string[]> = {
  'b:pileup': ['Expect delays', 'Alternate route: another city', 'Nobody had right of way', 'All lanes closed. All of them', 'The light was green. Briefly', 'Rush hour has been cancelled', 'Everybody braked. Nobody stopped', 'Details are still being exchanged', 'Merging went badly', 'Traffic is now permanent'],
  'b:chain': ['Billed per bang', 'One thing led to another', 'See previous bang', 'Technically one accident', 'Each one blames the one before', 'Dominoes, but insured', 'It escalated as expected', 'No refunds on the later ones'],
  'b:compound': ['Depreciation, but faster', 'They had only just been written off', 'New claim, same car', 'Insult, added to injury, itemised', 'Even the wreck is a wreck', 'Filed under: again', 'Our record was once per car'],
  'b:ship': ['You had one', 'It was sold to you as reusable', 'Landed. We are told this counts', 'Some assembly required', 'Warranty void on contact', 'Buffs right out', 'Returned in 41,000 parts', 'The deposit is gone too'],
  'b:cash': ['A clerical error in your favour', 'Somebody ticked the wrong box', 'Please do not mention it to Legal', 'We regret this already'],
};
/** Things without a remark of their own, by what the bill calls them. Plural or not, in every town they stand in. */
const BY_NAME: Record<string, string | readonly string[]> = {
  // anywhere
  'Old Money Building': ['The money is fine', 'New money now'], 'Historic Tower': ['Landmark status: under review', 'History has been made'], 'Midrise Offices': ['Lowrise offices', 'All meetings have been moved'], 'Consulting Firm': ['They will invoice us for this', 'They recommend a new building'], 'Grand Hotel': ['Late checkout: declined', 'The minibar is charged in full'], Hotel: ['Breakfast ended at ten', 'Do not disturb'],
  'Venture Capital Office': 'They are calling it a pivot', 'Apartment Block': ['Open plan now', 'Rents may finally come down'], 'Hedge Fund': 'Had bet against its own building', 'Medical Billing Center': 'We expect a bill for this bill', 'Class-A Office Space': 'Class C at best', 'Condo Building': ['The board has called a meeting', 'Sea view: from every floor'],
  'Records Office': 'There is no record of this', 'Office Tower': 'Return to office: postponed', 'Permit Office': 'Please take a number', 'Loft Building': 'Exposed brick. All of it', 'Law Offices': 'We will be hearing from them', 'Insurance Office': ['This one is awkward', 'They were at lunch. Obviously'],
  'Walk-Up Apartments': 'Walk-down now', 'Dentist Offices': 'This may sting a little', 'Converted Loft': 'Converted again', 'Podcast Studio': 'The final episode', Microbrewery: 'Notes of smoke and gypsum', Warehouse: 'Contents may have shifted', 'Functional Fitness Gym': 'Leg day', 'Self Storage': 'Nobody remembers what was in it',
  'Axe Throwing Bar': 'A waiver had been signed', 'Mattress Store': 'Everything must go. Everything went', 'Refinery Storage Tank': 'It was full', 'Third-Wave Coffee': 'It was a shock wave', 'Distillation Column': 'Distilled', 'Members-Only Salad Bar': 'Now open to the public', 'Boba Shop': 'Popped', Laundromat: 'Tumble, high heat',
  Bodega: 'The cat is fine. We checked', 'Vape Shop': 'One very large cloud', 'Strip Mall': 'Stripped', 'Botanical Garden': 'Pruned', 'Barn (load-bearing)': 'It was not', 'Factory Chimney': 'Has quit smoking', Smokestack: 'Has quit smoking', 'HOA President’s House': 'Fined for debris on the lawn', 'Dream Home': 'A wake-up call', 'Starter Home ($1.9M)': 'Move-in ready',
  Bungalow: 'No upper floors were affected', 'Split-Level': 'As advertised', 'Fulfillment Center': 'Unfulfilled', 'Pickleball Outlet': 'The neighbours sent flowers', 'Municipal Building': 'Office hours: over',
  'Traffic Signal': ['Was red anyway', 'Off in all directions', 'Nobody was looking at it'], 'Heritage Tree': ['Protected, on paper', 'Replanted. See you in 2140', 'Shade: discontinued'], 'Imported Palm': ['Return to sender', 'Was not from here'], 'Hot Dog Cart': ['Relish: everywhere', 'Mustard: total loss', 'Well done'], 'Fire Hydrant': ['It tried to help', 'Water damage: separate form'], 'Trash Can': ['Was already trash', 'Improved'], 'Inflatable Tube Man': 'Danced to the end', 'Cafe Umbrella': ['Not rated for this', 'Shade: withdrawn'], 'Digital Kiosk': ['Has no further information', 'Press 1 for damages'], Planter: ['Repotted', 'Soil: included'], 'Street Lamp': ['Lights out', 'It was daytime. It can wait'],
  // San Diego, Nevada, CERN
  'The Island (of the ship)': 'Deserted, as instructed', 'Hangar A': 'Nothing to see. Now truly', 'Hangar C': 'Also open now', 'Pressure Tank': 'Relieved', 'Jet Fuel': 'Flammable, as labelled', 'Nail Salon': 'Chipped', 'Hangar 1 (weather)': 'Partly cloudy', 'Hangar 2 (more weather)': 'Heavy showers of hangar', 'Hangar 3 (please stop asking)': 'We asked',
  'Budget Airliner': 'Priority boarding: declined', 'Fondue Gas': 'It has melted', 'Large Green Woman (plinth)': 'Give us your tired, your poor, your claims',
  // Paris
  'Literary Apartment': 'The last chapter', 'Philosophy Café': 'Does it exist? Not any more', 'Apartment (19 m², €1.2M)': 'Now 0 m². Same price', 'Rent-Controlled Paradise': 'The rent has not changed', 'Café (closed for lunch)': 'Still closed', 'Small Hotel, Smaller Rooms': 'The rooms are larger now', Notary: 'Signed, sealed, scattered', 'Sixth Floor, No Elevator': 'Ground floor now',
  'Hall of Butter': 'Browned', 'Hall of Other Cheese': 'Also ripe', 'Hall of Regret': 'Fully stocked', 'Artisanal Boulangerie': 'Crust: excellent', 'Croissant Laboratory': 'Eighty-one layers of rubble', 'The Good Boulangerie': 'The queue has moved on',
  // Tokyo
  'Trading House': 'Trading: suspended', 'Very Polite Bank': 'It apologised first', 'Reinsurance Company': 'They insured us', 'Electronics, Twelve Floors': 'Twelve floors of discounts', 'Department Store': 'Household goods: ground floor. All of them', 'Business Hotel': 'Business is concluded', 'Cram School': 'Class dismissed', 'Apartment (11 m²)': 'It had a loft bed',
  'Karaoke, Nine Floors': 'One last song', 'Stationery Paradise': 'Staples: everywhere', 'Offices, Eight Tiny Floors': 'One tiny pile', 'Family Business, 14th Generation': 'There will be a 15th', 'Noodle Shop': 'Slurped', 'Pachinko Hall': 'All balls paid out', 'Convenience Store': 'Open again in 20 minutes', 'The Other Convenience Store': 'Open again in 19 minutes', 'Vending Machines, Wholesale': 'Exact change only', 'Pole Transformer': 'Now below the pole',
};
/** Said here in place of what the simulation has to say: these two are read under a picture that gets passed around. */
const INSTEAD: Record<string, string> = { 'The Needle Building': 'Lost its point', 'The Wedge': 'Now in use as a doorstop' };
/** Lines without an amount, one per bill at most. They cost nothing, so the sum still adds up. */
const HOUSE: readonly (readonly [label: string, note?: string])[] = [
  ['Turn signal (not used)'], ['Attempts to brake (none)'], ['Residents (all evacuated)', 'Fine. Furious, but fine'], ['Apology (verbal)', 'Not accepted'], ['Parking, first 15 minutes', 'Validated'], ['Remorse (undeclared)'], ['Skid marks (none found)'], ['Your deposit', 'It was never coming back'],
  ['Pilot licence (a library card)'], ['Good intentions (unverified)'], ['Witnesses (one entire city)'], ['Spare key', 'It will not help'], ['Second opinion', 'Same as the first'], ['Landing legs (still in the box)'], ['Seat belt (worn)', 'Credit where it is due'],
];
const FINE: readonly string[] = [
  'Payment due: immediately. We accept cash, card, or a replacement city. The good driver discount has been reviewed and found hilarious.',
  'The city was evacuated before impact. Everybody is fine and most of them were filming. Your premium is not fine.',
  'Disputes must be filed in person at our claims office. Please see the list above for the current condition of our claims office.',
  'This is not a bill. It is a very large number. The bill follows as soon as the printer has calmed down.',
  'Clause 14 (Rockets) advises you not to admit fault. Clause 15 is a photograph of you at the controls.',
  'Your premium is about to change. We suggest sitting down. We would offer you a chair, but please see above.',
  'We value your loyalty and ask you to consider other insurers. A list of insurers we dislike is enclosed.',
];
const pick = <T>(list: readonly T[], h: number): T => list[h % list.length];

adjuster.remark = (it: Pick<LedgerItem, 'key' | 'label' | 'note'>, h: number) => { const own = ALWAYS[it.key] ?? INSTEAD[it.label] ?? (it.note ? undefined : BY_NAME[it.label]); return typeof own === 'object' ? pick(own, h >>> (it.label.length % 7)) : own ?? it.note; };
adjuster.house = (h: number) => pick(HOUSE, h >>> 9);
adjuster.fine = (h: number) => pick(FINE, h >>> 5);
