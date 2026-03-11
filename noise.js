// Wrapper and generator for Toroidal (Wrapping) Perlin Noise
const Noise = {
    seed: Math.random(),

    random: function (x, y) {
        // Better deterministic hashing for non-integer noise
        const dot = Math.sin(x * 12.9898 + y * 78.233 + this.seed) * 43758.5453;
        return dot - Math.floor(dot);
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

        // Force integer wrapping to prevent "choppiness" at non-integer boundaries
        const wW = Math.max(1, Math.round(wrapWidth));
        const wH = Math.max(1, Math.round(wrapHeight));

        const wx0 = ((x0 % wW) + wW) % wW;
        const wx1 = ((x1 % wW) + wW) % wW;
        const wy0 = ((y0 % wH) + wH) % wH;
        const wy1 = ((y1 % wH) + wH) % wH;

        const tx = x - x0;
        const ty = y - y0;

        const u = this.fade(tx);
        const v = this.fade(ty);

        const p00 = this.random(wx0, wy0);
        const p10 = this.random(wx1, wy0);
        const p01 = this.random(wx0, wy1);
        const p11 = this.random(wx1, wy1);

        const x1Interp = this.lerp(u, p00, p10);
        const x2Interp = this.lerp(u, p01, p11);
        return this.lerp(v, x1Interp, x2Interp);
    },

    get2D: function (x, y, scale = 30.0, octaves = 4, wrapWidth = 1000, wrapHeight = 1000) {
        let total = 0;
        let frequency = 1;
        let amplitude = 1;
        let maxValue = 0;

        for (let i = 0; i < octaves; i++) {
            // Apply scale and frequency
            const nx = (x / scale) * frequency;
            const ny = (y / scale) * frequency;

            // Wrapping bounds MUST be synchronized with the frequency
            const nwW = (wrapWidth / scale) * frequency;
            const nwH = (wrapHeight / scale) * frequency;

            total += this.getNoiseMapWrap(nx, ny, nwW, nwH) * amplitude;

            maxValue += amplitude;
            amplitude *= 0.5;
            frequency *= 2;
        }

        return total / maxValue;
    }
};
