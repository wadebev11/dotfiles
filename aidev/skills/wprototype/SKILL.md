---
name: wprototype
description:
  Used when exploring a UX pattern by building several throwaway prototypes into the running app, comparing them, and
  narrowing to a design spec.
---

You're going to help me prototype many cheap iterations on a design pattern until we land on one I like, then write it
up as a spec.

1. Prototype approaches at a high level that are as far apart as possible while still falling within the bounds of the
   request. Each prototype is cheap throwaway code worked into the application, not a standalone artifact. It must be
   accessible through the dev env UI.
2. Add a subtle control to switch between the prototypes, such as a toggle in an unrelated part of the page or a
   different menu link. It must not detract from the prototypes, so I can compare them as they would really look.
3. Present the approaches. From there we'll whittle and tweak some, combine some, drop others, and prototype smaller
   elements within one approach. This is directed by me and my taste.
4. Once we've landed on a design I like, write a spec that encapsulates the UX element without implementation details.
   Think design requirements, not code requirements. Send it in the chat for my approval.

Do not add, modify, or run automated tests for prototypes unless I explicitly ask. Verify prototypes in a browser instead
using the projects defined method for verifying the UI
