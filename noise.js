// Wrapper and generator for Toroidal (Wrapping) Perlin Noise
const Noise = {
    // Simple seeded random
    seed: Math.random(),

    random: function (x, y) {
        const dot = x * 12.9898 + y * 78.233 + this.seed;
        return (Math.sin(dot) * 43758.5453) % 1;
    },

    fade: function (t) { return t * t * t * (t * (t * 6 - 15) + 10); },
    lerp: function (t, a, b) { return a + t * (b - a); },

    // Get smooth noise at a coordinate, wrapping at modulo bounds
    getNoiseMapWrap: function (x, y, wrapWidth, wrapHeight) {
        // Integer bounds
        let x0 = Math.floor(x);
        let y0 = Math.floor(y);
        let x1 = x0 + 1;
        let y1 = y0 + 1;

        // Wrap the grid cells
        const wx0 = ((x0 % wrapWidth) + wrapWidth) % wrapWidth;
        const wx1 = ((x1 % wrapWidth) + wrapWidth) % wrapWidth;
        const wy0 = ((y0 % wrapHeight) + wrapHeight) % wrapHeight;
        const wy1 = ((y1 % wrapHeight) + wrapHeight) % wrapHeight;

        // Fractional part
        const tx = x - x0;
        const ty = y - y0;

        const u = this.fade(tx);
        const v = this.fade(ty);

        // Get random values for the 4 corners of the cell
        const p00 = this.random(wx0, wy0);
        const p10 = this.random(wx1, wy0);
        const p01 = this.random(wx0, wy1);
        const p11 = this.random(wx1, wy1);

        // Interpolate
        const x1Interp = this.lerp(u, p00, p10);
        const x2Interp = this.lerp(u, p01, p11);
        return this.lerp(v, x1Interp, x2Interp);
    },

    // Main multi-octave FBM generator
    get2D: function (x, y, scale = 30.0, octaves = 4, wrapWidth = 256, wrapHeight = 256) {
        let total = 0;
        let frequency = 1;
        let amplitude = 1;
        let maxValue = 0;

        for (let i = 0; i < octaves; i++) {
            // Apply scale and frequency to coordinates
            const nx = (x / scale) * frequency;
            const ny = (y / scale) * frequency;

            // The wrapping bounds also need to scale with frequency
            const nwW = (wrapWidth / scale) * frequency;
            const nwH = (wrapHeight / scale) * frequency;

            total += this.getNoiseMapWrap(nx, ny, nwW, nwH) * amplitude;

            maxValue += amplitude;
            amplitude *= 0.5;
            frequency *= 2;
        }

        return total / maxValue; // Normalize 0 to 1
    }
};
