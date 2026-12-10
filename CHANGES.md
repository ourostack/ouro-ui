# Changes in this release

- Fixed: A TimeGrid event now holds its title, time and description in a box exactly as tall as its lines, so a line it leaves out starts where the box ends instead of being cut through its edge.
- Fixed: A TimeGrid no longer clips its scroll area a second time at the edge its viewport already scrolls under, and a TimeGrid event stacks the lines it leaves out below its box instead of in a column beside it.
