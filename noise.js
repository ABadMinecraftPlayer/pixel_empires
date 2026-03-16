// Toroidal (Wrapping) Perlin-style Noise Engine
const Noise = {
    seed: Math.random(),

    // Gradient vectors for standard Perlin
    gradients: [
        [1, 1], [-1, 1], [1, -1], [-1, -1],
        [1, 0], [-1, 0], [0, 1], [0, -1]
    ],

    hash: function (x, y) {
        // Stronger deterministic hash
        let h = Math.sin(x * 12.9898 + y * 78.233 + this.seed) * 43758.5453123;
        return h - Math.floor(h);
    },

    getGradient: function (ix, iy, wx, wy) {
        // Wrap grid indices
        const x = ((ix % wx) + wx) % wx;
        const y = ((iy % wy) + wy) % wy;
        const h = Math.floor(this.hash(x, y) * 8);
        return this.gradients[h];
    },

    dot: function (g, x, y) {
        return g[0] * x + g[1] * y;
    },

    fade: function (t) { return t * t * t * (t * (t * 6 - 15) + 10); },
    lerp: function (t, a, b) { return a + t * (b - a); },

    get2D: function (x, y, scale = 100, octaves = 4, wrapW = 1000, wrapH = 1000) {
        let total = 0;
        let frequency = 1;
        let amplitude = 1;
        let maxValue = 0;

        for (let i = 0; i < octaves; i++) {
            const nx = (x / scale) * frequency;
            const ny = (y / scale) * frequency;
            const wX = Math.max(1, Math.round((wrapW / scale) * frequency));
            const wY = Math.max(1, Math.round((wrapH / scale) * frequency));

            total += this.getSingleOctave(nx, ny, wX, wY) * amplitude;

            maxValue += amplitude;
            amplitude *= 0.5;
            frequency *= 2;
        }

        return total / maxValue;
    },

    getSingleOctave: function (x, y, wX, wY) {
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        const x1 = x0 + 1;
        const y1 = y0 + 1;

        const sx = this.fade(x - x0);
        const sy = this.fade(y - y0);

        const g00 = this.getGradient(x0, y0, wX, wY);
        const g10 = this.getGradient(x1, y0, wX, wY);
        const g01 = this.getGradient(x0, y1, wX, wY);
        const g11 = this.getGradient(x1, y1, wX, wY);

        const n00 = this.dot(g00, x - x0, y - y0);
        const n10 = this.dot(g10, x - x1, y - y0);
        const n01 = this.dot(g01, x - x0, y - y1);
        const n11 = this.dot(g11, x - x1, y - y1);

        const res = this.lerp(sy,
            this.lerp(sx, n00, n10),
            this.lerp(sx, n01, n11)
        );

        return (res + 1) / 2; // Normalize to [0, 1]
    }
};
