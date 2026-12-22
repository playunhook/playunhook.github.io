// What we want each puzzle to be. `want` is the target effort: the median number of moves the
// solver has to try before it gets out. The final order comes from the measured value.
export const SPECS = [
  { id: 'hook', name: 'Off the hook', pieces: ['sHook', 'ring'], want: [6, 16] },
  { id: 'antlers', name: 'Antlers', pieces: ['hooks', 'ring'], want: [6, 16] },
  { id: 'ribbons', name: 'Two ribbons', pieces: ['alpha', 'alpha'], want: [14, 30] },
  { id: 'nails', name: 'Bent nails', pieces: ['nail', 'nail'], want: [28, 70] },
  { id: 'cranks', name: 'Elbow room', pieces: ['crank', 'crank'], want: [50, 90] },
  { id: 'coil', name: 'Key on a spring', pieces: ['spring', 'bigRing'], want: [0, 1e9], coil: true },
  { id: 'horseshoes', name: 'Bad luck horseshoes', pieces: ['shackle', 'shackle'], want: [80, 160] },
  { id: 'hearts', name: 'Locked horns', pieces: ['hooks', 'hooks'], want: [90, 200] },
  { id: 'snakes', name: 'Snake pit', pieces: ['snake', 'snake'], want: [150, 320] },
  { id: 'triangles', name: 'Love triangles', pieces: ['triangle', 'triangle'], want: [250, 480] },
  { id: 'flags', name: 'Crossed flags', pieces: ['flag', 'flag'], want: [300, 700] },
  { id: 'trio', name: 'Three is a crowd', pieces: ['shackle', 'hooks', 'bigRing'], want: [150, 900] },
  { id: 'keys', name: 'Lost keys', pieces: ['key', 'key'], want: [450, 1200] },
  { id: 'rings', name: 'Eye to eye', pieces: ['om', 'om'], want: [700, 1800] },
  { id: 'knot', name: 'Pretzel logic', pieces: ['wedge', 'curl'], want: [1000, 3000] },
  { id: 'trinity', name: 'The last tangle', pieces: ['curl', 'triangle', 'curl'], want: [1500, 9000] },
];
