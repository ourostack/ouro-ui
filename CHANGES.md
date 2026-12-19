# Changes in this release

- Fixed: Ouro Feel's layout watch undoes only the animated transform of a panel before comparing its layout, so a scale-in that holds still is not a jump and a layout move beside a transform still is (#6818).
- Fixed: Ouro Feel's layout watch counts a box that jumps on a frame whose animations have not started yet, which WebKit paints for the first frame of a collapse.
