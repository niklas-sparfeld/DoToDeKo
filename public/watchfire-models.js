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

export function trestle(b) {
  for (const side of [-1,1]) {
    const x=side*36
    b(x,0,0,16,12,17,steel)
    b(x,12,0,10,90,10,oak)
    for (const y of [12,64,92]) b(x,y,0,13,6,13,bronze)
    for (let i=0;i<5;i++) b(x-side*i*4,70+i*5,0,6,7,8,pine)
    b(x,102,0,17,6,17,jade)
    b(x,108,0,9,5,9,bronze)
  }
  b(0,94,0,90,9,12,iron)
  for (let i=0;i<5;i++) b(0,88-i*4,0,13+i*3,4,13+i*3,i===4 ? gold : bronze)
  b(0,63,0,5,6,5,iron)
  b(0,0,32,30,5,30,iron)
  b(0,5,32,24,4,24,bronze)
}

export function snuffer(b) {
  // Flared iron skirt, riveted ribs and a toothed carriage.
  for (const [y,w,h,c] of [[0,58,5,iron],[5,56,4,bronze],[9,50,5,iron],[14,44,8,steel],
    [22,38,8,iron],[30,32,6,steel],[36,25,5,bronze],[41,17,7,iron]]) b(0,y,0,w,h,w,c)
  for (const side of [-1,1]) {
    for (let j=-2;j<=2;j++) {
      b(j*10,5,side*28,3,3,2,gold)
      b(side*28,5,j*10,2,3,3,gold)
    }
    for (let i=0;i<4;i++) {
      b(side*(20-3*i),10+i*7,0,4,8,48-i*6,iron)
      b(0,10+i*7,side*(20-3*i),48-i*6,8,4,iron)
    }
    b(side*8,19,21,10,4,3,'#ff5425')
    b(side*8,19,-21,10,4,3,'#ff5425')
  }
  b(0,48,0,30,5,12,iron)
  for (const x of [-10,10]) b(x,46,0,8,10,15,bronze)
}

export function sleepers(b) {
  for (let x=-312;x<=312;x+=16) {
    b(x,-9,0,9,10,46,oak)
    b(x,1,0,9,1,46,pine)
    for (const z of [-16,16]) {
      b(x,2,z,12,2,10,steel)
      b(x,4,z+Math.sign(z)*4,3,2,3,bronze)
    }
  }
}

export function winchWheel(b) {
  for (const side of [-1,1]) {
    const x = side*11
    b(x,0,0,5,21,5,oak)
    b(x,18,0,6,6,18,steel)
    b(x,15,0,6,12,14,bronze)
    b(x,13,0,6,16,8,bronze)
    b(side*15,18,0,3,6,6,gold)
  }
  for (let i=-3;i<=3;i++) b(i*3,14,0,2,12,12,pine)
}

export function cliffGate(b) {
  for (const side of [-1,1]) {
    for (let j=0;j<4;j++) {
      const z=side*(37+j*32)
      const h=[100,84,76,51][j]
      b(-12,-7,z,32,h,34,steel)
      b(1,-7,z,14,h-19,26,'#40465a')
      b(-12,h-7,z,34,5,34,'#798276')
    }
    const z=side*26
    b(0,0,z,24,76,14,iron)
    for (let j=0;j<6;j++) b(12,2+j*12,z,6,9,16,j%2 ? steel : '#697280')
    b(16,33,z,8,19,8,bronze)
    b(16,43,z,10,6,10,gold)
  }
  b(0,70,0,28,14,77,steel)
  b(0,84,0,30,4,80,bronze)
  for (let j=0;j<8;j++) b(0,88,10*j-35,24,9,6,iron)
  b(14,64,0,7,23,17,bronze)
  b(18,70,0,3,12,5,gold)
}
