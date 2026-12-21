// Display parts in local voxels. Walkable decks, rails and crank bases use
// the shared collision geometry in light-models.
const oak = '#653a29', pine = '#a16137', iron = '#263446', steel = '#526177'
const bronze = '#b26732', gold = '#ffc66a', jade = '#266064'

export function gallery(b) {
  for (let i = 0; i < 50; i++) {
    const x = i * 16 - 392
    b(x, 3, 0, 15, 1, 44, i % 3 ? pine : '#b57648')
    for (const z of [-17,17]) b(x,4,z,2,1,2,iron)
  }
  for (const z of [-22,22]) {
    b(0,0,z,800,4,3,oak)
    b(0,4,z,800,1,2,bronze)
  }
  // The common dousing bar runs behind all three lamps.
  b(-32,30,-15,540,5,5,iron)
  for (let x = -288; x <= 224; x += 32) b(x,29,-15,4,7,7,bronze)
}

export function lampTower(b) {
  for (const [y,w,h,c] of [[4,30,4,iron],[8,26,10,steel],[18,30,3,bronze],[21,20,16,oak],
    [37,32,5,iron],[42,44,4,bronze],[46,38,3,gold],[49,34,4,iron]]) b(0,y,0,w,h,w,c)
  for (const x of [-1,1]) for (const z of [-1,1]) {
    b(x*9,8,z*9,5,30,5,pine)
    b(x*14,53,z*14,5,34,5,oak)
    for (const y of [53,78]) b(x*14,y,z*14,7,6,7,bronze)
    b(x*21,81,z*21,4,9,4,gold)
  }
  b(0,53,0,22,28,22,'#301e26')
  b(0,83,0,46,5,46,oak)
  for (let i=0; i<7; i++) {
    const w=52-i*7
    b(0,88+i*4,0,w,4,w,[jade,'#387e79','#46968a'][i%3])
    b(0,88+i*4,0,w+1,1,w+1,i ? jade : bronze)
  }
  b(0,116,0,8,5,8,bronze)
  b(0,121,0,3,9,3,gold)
  b(5,126,0,10,4,2,'#cd4d30')
  b(0,23,0,33,5,5,iron)
}

export function shutter(b) {
  for (let i=0;i<5;i++) b(0,i*5,0,23,4,2,i%2 ? steel : iron)
  b(0,0,0,25,3,4,gold)
  for (const x of [-8,8]) b(x,0,1,2,24,2,bronze)
}

export function crank(b) {
  for (let i=0;i<12;i++) {
    const t=i*Math.PI/6
    b(Math.round(9*Math.cos(t)),Math.round(9*Math.sin(t))-2,0,5,5,3,bronze)
  }
  b(0,-1,0,18,3,3,gold)
  b(0,-9,0,3,18,3,gold)
  b(0,-3,0,6,6,6,iron)
  b(9,-2,3,4,4,8,gold)
}
