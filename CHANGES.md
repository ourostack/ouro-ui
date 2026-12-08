# Changes in this release

- Ouro Feel: `motionSettleJumps` leaves out a settling element's move with a scroll that carries it, in full or in part (MessageList's rows), where it read it as a settle that jumped; a move further than the scroll, or against it, still counts, and a step that starts and ends out of sight is left out.
