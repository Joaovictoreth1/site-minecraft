export const BLOCKS = Object.freeze({
    AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COBBLESTONE: 4,
    WOOD: 5, LEAVES: 6, SAND: 7, WATER: 8, GLASS: 9,
    PLANKS: 10, GOLD: 11, SNOW: 12, BEDROCK: 13,
    COAL_ORE: 14, IRON_ORE: 15, DIAMOND_ORE: 16, BRICKS: 17, OBSIDIAN: 18,
    CACTUS: 20, BOOKSHELF: 23, CRAFTING_TABLE: 24, RED_FLOWER: 25, YELLOW_FLOWER: 26,
    TORCH: 27, CHEST: 28,
    PICKAXE: 100, AXE: 101, SWORD: 102, STICK: 103, APPLE: 104, ROTTEN_FLESH: 105,
    STONE_PICKAXE: 106, STONE_SWORD: 107, PORKCHOP: 108,
    FURNACE: 29, TALL_GRASS: 30, WOOL: 31, BED: 32,
    IRON_INGOT: 109, IRON_PICKAXE: 110, IRON_SWORD: 111
});

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 64;
export const WATER_LEVEL = 20;
export const STARTER_CHEST = Object.freeze({ x: 8, y: 23, z: 5 });

export class SimpleNoise {
    constructor(seedOffset = 0) {
        this.p = new Uint8Array(256);
        for(let i=0;i<256;i++) this.p[i] = (i * 131 + seedOffset * 17 + 73) & 255;
    }
    fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    lerp(t, a, b) { return a + t * (b - a); }
    grad(h, x, z) { let h0 = (h || 0) & 3; let u = h0<2?x:z, v = h0<2?z:x; return ((h0&1)===0?u:-u) + ((h0&2)===0?v:-v); }
    noise(x, z) {
        let X = Math.floor(x)&255, Z = Math.floor(z)&255; x -= Math.floor(x); z -= Math.floor(z);
        let u = this.fade(x), w = this.fade(z);
        let A = (this.p[X]+Z)&255, AA = this.p[A&255], AB = this.p[(A+1)&255];
        let B = (this.p[(X+1)&255]+Z)&255, BA = this.p[B&255], BB = this.p[(B+1)&255];
        return this.lerp(w, this.lerp(u, this.grad(AA,x,z), this.grad(BA,x-1,z)), this.lerp(u, this.grad(AB,x,z-1), this.grad(BB,x-1,z-1)));
    }
    fBm(x, z, oct=3, sc=0.03) { let t=0, a=1, f=sc, m=0; for(let i=0;i<oct;i++){ t+=this.noise(x*f,z*f)*a; m+=a; a*=0.5; f*=2; } return t/m; }
}
const bGen = new SimpleNoise(12);
const nGen = new SimpleNoise(99);
const tempGen = new SimpleNoise(245);

export function getBiome(wx, wz) {
    if(wx >= -2 && wx <= 18 && wz >= -2 && wz <= 18) return 'plains';
    let temp = tempGen.fBm(wx, wz, 2, 0.015);
    let heightMod = bGen.fBm(wx, wz, 3, 0.02);
    if(temp > 0.22) return 'desert';
    if(temp < -0.22) return 'snow';
    if(heightMod > 0.25) return 'mountains';
    return 'plains';
}

export function getTerrainHeight(wx, wz, biome) {
    let n = nGen.fBm(wx, wz, 3, 0.025);
    let base = 22 + Math.floor(n * 9);
    if(biome === 'mountains') base += Math.floor(Math.max(0, bGen.fBm(wx, wz, 2, 0.03)) * 18);
    if(biome === 'desert') base = 21 + Math.floor(n * 4);
    // Aplanar zona do Forte Inicial (0..16, 0..16)
    if(wx >= -2 && wx <= 18 && wz >= -2 && wz <= 18) return 22;
    return Math.max(6, Math.min(CHUNK_HEIGHT - 10, base));
}

export function generateTerrain(cx, cz) {
    const S = CHUNK_SIZE, H = CHUNK_HEIGHT;
    const data = new Uint8Array(S * H * S);
    const idx = (x, y, z) => x + z * S + y * S * S;

    for(let x = 0; x < S; x++) {
        for(let z = 0; z < S; z++) {
            let wx = cx * S + x, wz = cz * S + z;
            let biome = getBiome(wx, wz);
            let h = getTerrainHeight(wx, wz, biome);

            for(let y = 0; y < H; y++) {
                if(y === 0) {
                    data[idx(x, y, z)] = BLOCKS.BEDROCK;
                } else if(y < h - 3) {
                    let r = Math.abs(Math.sin(wx * 12.9898 + y * 78.233 + wz * 37.719));
                    if(y < 10 && r > 0.985) data[idx(x, y, z)] = BLOCKS.DIAMOND_ORE;
                    else if(y < 16 && r > 0.97) data[idx(x, y, z)] = BLOCKS.GOLD;
                    else if(y < 22 && r > 0.95) data[idx(x, y, z)] = BLOCKS.IRON_ORE;
                    else if(r > 0.93) data[idx(x, y, z)] = BLOCKS.COAL_ORE;
                    else data[idx(x, y, z)] = BLOCKS.STONE;
                } else if(y < h) {
                    data[idx(x, y, z)] = biome === 'desert' ? BLOCKS.SAND : BLOCKS.DIRT;
                } else if(y === h) {
                    if(h < WATER_LEVEL) data[idx(x, y, z)] = BLOCKS.SAND;
                    else if(biome === 'desert') data[idx(x, y, z)] = BLOCKS.SAND;
                    else if(biome === 'snow') data[idx(x, y, z)] = BLOCKS.SNOW;
                    else if(biome === 'mountains' && h > 31) data[idx(x, y, z)] = BLOCKS.STONE;
                    else data[idx(x, y, z)] = BLOCKS.GRASS;
                } else if(y <= WATER_LEVEL) {
                    data[idx(x, y, z)] = BLOCKS.WATER;
                }
            }

            // Vegetação procedural fora do forte
            let inFort = (wx >= 1 && wx <= 15 && wz >= 1 && wz <= 15);
            if(!inFort && h > WATER_LEVEL && h < H - 8) {
                let hash = Math.abs(Math.sin(wx * 19.19 + wz * 73.13));
                if(biome === 'plains' || biome === 'snow') {
                    if(hash > 0.985 && x >= 2 && x <= S - 3 && z >= 2 && z <= S - 3) {
                        // Árvore
                        let th = 4 + (Math.floor(hash * 100) % 2);
                        for(let ty = 1; ty <= th; ty++) data[idx(x, h + ty, z)] = BLOCKS.WOOD;
                        for(let lx = -2; lx <= 2; lx++) for(let lz = -2; lz <= 2; lz++) for(let ly = th - 1; ly <= th + 1; ly++) {
                            if(Math.abs(lx) + Math.abs(lz) + Math.abs(ly - th) <= 3 && data[idx(x + lx, h + ly, z + lz)] === 0) {
                                data[idx(x + lx, h + ly, z + lz)] = BLOCKS.LEAVES;
                            }
                        }
                    } else if(biome === 'plains' && hash > 0.94 && hash < 0.96) {
                        data[idx(x, h + 1, z)] = hash > 0.95 ? BLOCKS.RED_FLOWER : BLOCKS.YELLOW_FLOWER;
                    }
                } else if(biome === 'desert' && hash > 0.988) {
                    data[idx(x, h + 1, z)] = BLOCKS.CACTUS;
                    data[idx(x, h + 2, z)] = BLOCKS.CACTUS;
                }
            }
            let tallGrassHash = Math.sin(wx * 127.1 + wz * 311.7) * 43758.5453;
            tallGrassHash -= Math.floor(tallGrassHash);
            const insideTallGrassFort = wx >= -2 && wx <= 18 && wz >= -2 && wz <= 18;
            if(biome === 'plains' && data[idx(x, h, z)] === BLOCKS.GRASS &&
               h > WATER_LEVEL && h < H - 8 && !insideTallGrassFort &&
               data[idx(x, h + 1, z)] === BLOCKS.AIR && tallGrassHash < 0.12) {
                data[idx(x, h + 1, z)] = BLOCKS.TALL_GRASS;
            }
        }
    }

    // Construir Forte Clássico Tutorial Xbox 360 no chunk (0, 0)
    if(cx === 0 && cz === 0) {
        const baseH = 22;
        for(let fx = 3; fx <= 13; fx++) {
            for(let fz = 3; fz <= 13; fz++) {
                data[idx(fx, baseH, fz)] = BLOCKS.COBBLESTONE;
                if(fx === 3 || fx === 13 || fz === 3 || fz === 13) {
                    // Entrada aberta no lado sul (z=13, x=8)
                    if(!(fz === 13 && (fx === 7 || fx === 8 || fx === 9))) {
                        data[idx(fx, baseH + 1, fz)] = BLOCKS.PLANKS;
                        if((fx + fz) % 2 === 0) data[idx(fx, baseH + 2, fz)] = BLOCKS.COBBLESTONE;
                    }
                }
            }
        }
        // Baú Inicial, Bancada de Trabalho e Tochas no Forte
        data[idx(STARTER_CHEST.x, STARTER_CHEST.y, STARTER_CHEST.z)] = BLOCKS.CHEST;
        data[idx(6, baseH + 1, 5)] = BLOCKS.CRAFTING_TABLE;
        data[idx(10, baseH + 1, 5)] = BLOCKS.BOOKSHELF;
        data[idx(4, baseH + 2, 4)] = BLOCKS.TORCH;
        data[idx(12, baseH + 2, 4)] = BLOCKS.TORCH;
        data[idx(6, baseH + 2, 13)] = BLOCKS.TORCH;
        data[idx(10, baseH + 2, 13)] = BLOCKS.TORCH;
    }
    return data;
}
