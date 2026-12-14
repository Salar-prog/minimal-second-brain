import { FSRS, Rating, createEmptyCard } from "ts-fsrs";
const fsrs = new FSRS();

/**
 * Create a new card with due set to now (immediately due).
 * Returns the card object from ts-fsrs createEmptyCard.
 */
export function newCard() {
  return createEmptyCard(new Date());
}

/**
 * Grade a card with the given rating string ("Again", "Hard", "Good", "Easy").
 * Accepts a card state (with due as Date or ISO string), passes to FSRS.next(),
 * and returns { ...card, rating: r, log }.
 */
// RATING_NAMES is indexed by the numeric rating value (1-4)
const RATING_NAMES = ["Manual", "Again", "Hard", "Good", "Easy"];

export function grade(state, r) {
  const ratingName = RATING_NAMES[r] ?? r;
  const cardInput = {
    ...state,
    due: state.due ? new Date(state.due) : new Date(),
    last_review: state.last_review ? new Date(state.last_review) : undefined,
  };
  const { card, log } = fsrs.next(cardInput, new Date(), Rating[ratingName]);
  return { ...card, rating: ratingName, log };
}