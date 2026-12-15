# Cards

While the Quick Access menu is open, a few cards left of it show what you have
been playing. The game running now comes first, as **Current session**, with
its time so far; the others, as **Recently**, each say why they are there, like
"Played 3 times this week". A game's name and its reason take one line each; on
the card that has the focus, they move to show the rest.

<p align="center">
  <img src="../assets/screenshots/cards-stack.png" alt="The cards stacked beside the Quick Access menu, the game running first" width="768">
</p>

## Layout and look

The **Cards** section of the panel sets how they are drawn:

- **Layout**: stacked beside the menu, a centered list, or a centered grid of 2,
  3, 4 or 6 blocks (**Grid size**), with the text below or beside the picture.
- **Picture on each card** and **Picture in the grid**: the game's icon, cover
  or banner, or an icon for the kind of card; with **Show icons** off, the cards
  have none.
- **Cards' look**: native, like the client's own surfaces, or QuickLayer's
  clean one.
- **Show the game running now** keeps the first card for the current session.
- **Show cards** hides them all; QuickLayer keeps recording.

Every colour and size of the cards is one of the core's `--ql-*` tokens, so a
theme can restyle them.

When something widens the menu, like another plugin's column or the friends'
chat, the cards step aside until it narrows again. **Reload the cards** in the
panel draws them anew.

## When there is little to say

With no history yet, one dim note says to play something; with too little
play to tell what matters, it says so instead of guessing. The same note says
when capture is paused or not available.

## What a card does

Selecting a card opens its game in the statistics. The options button opens a
menu with **See in QuickLayer**, **Game page**, **Play** (or **Back to the
game** for the one running) and **Hide from the cards**. A hidden game is
listed at the end of the **Cards** section, with **Show** to bring it back.

Left on the D-pad, from a control at the panel's left edge, takes the focus to
the first card; right at the cards' edge or B gives it back to that control.
