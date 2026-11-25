/**
 * The one Cibus Catch game for the app, mounted in the /view layout.
 * A connection drop and the "cibus" search both open this, so two can never stack.
 * `fromDrop` marks a game opened by a drop: only that one closes itself when back online.
 */
export const game = $state({ open: false, fromDrop: false });
