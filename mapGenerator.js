// Map Generation Logic: Geological Continent System with Chunking
const MapGenerator = {
    width: 1000,
    height: 1000,
    mapData: null,
    resourceData: null,
    humidityData: null,
    tempData: null,
    isGenerating: false,

    Biomes: {
        OCEAN: 0,
        MEDITERRANEAN: 1,
        TROPICAL_RAINFOREST: 2,
        TROPICAL_SAVANNA: 3,
        DESERT: 4,
        TEMPERATE_GRASSLAND: 5,
        TEMPERATE_DECIDUOUS_FOREST: 6,
        TEMPERATE_CONIFEROUS_FOREST: 7,
        TAIGA: 8,
        TUNDRA: 9,
        ALPINE: 10
    },

    generate: async function (options, onProgress) {
        if (this.isGenerating) return;
        this.isGenerating = true;

        console.log("Generating Grand Strategy World (Chunked)...");
        this.width = Math.max(1000, options?.width || 1000);
        this.height = Math.max(1000, options?.height || 1000);

        const globalTemp = options?.globalTemp ?? 0.4;

        this.mapData = new Int32Array(this.width * this.height);
        this.resourceData = new Int8Array(this.width * this.height);
        this.humidityData = new Float32Array(this.width * this.height);
        this.tempData = new Float32Array(this.width * this.height);

        this.Resources = { NONE: 0, FOOD: 1, IRON: 2, TIMBER: 3, GOLD: 4, OIL: 5, RARE: 6 };

        const seedE = Math.random() * 10000;
        const seedM = Math.random() * 10000;
        const seedT = Math.random() * 10000;
        const seedP = Math.random() * 10000;
        const seedR = Math.random() * 10000;

        // Pass 1: Initial Elevation & Climate
        let rawElevation = new Float32Array(this.width * this.height);
        await this.processChunks(this.height, (y) => {
            for (let x = 0; x < this.width; x++) {
                const idx = y * this.width + x;
                const lat = 1.0 - Math.abs((y / this.height) - 0.5) * 2;

                Noise.seed = seedE;
                let baseE = Noise.get2D(x, y, 150.0, 5, this.width, this.height);
                const jaggedness = 0.15 + (1.0 - lat) * 0.35;
                let detailE = Noise.get2D(x, y, 20.0, 4, this.width, this.height) * jaggedness;
                let e = (baseE * 0.85) + (detailE * 0.15) + 0.1;

                Noise.seed = seedP;
                let plate = Noise.get2D(x, y, 100.0, 2, this.width, this.height);
                if (Math.abs(plate - 0.5) < 0.04) {
                    e += (0.04 - Math.abs(plate - 0.5)) * 15.0 * 0.2;
                }
                rawElevation[idx] = e;
            }
        }, (p) => onProgress?.(p * 0.33, "Phase 1: Geological Sculpting"));

        // Pass 2: Convolution / Diffusion
        let diffusedElevation = new Float32Array(this.width * this.height);
        await this.processChunks(this.height, (y) => {
            for (let x = 0; x < this.width; x++) {
                const idx = y * this.width + x;
                const up = ((y - 1 + this.height) % this.height) * this.width + x;
                const down = ((y + 1) % this.height) * this.width + x;
                const left = y * this.width + ((x - 1 + this.width) % this.width);
                const right = y * this.width + ((x + 1) % this.width);

                diffusedElevation[idx] = (
                    rawElevation[idx] * 0.4 +
                    rawElevation[up] * 0.15 +
                    rawElevation[down] * 0.15 +
                    rawElevation[left] * 0.15 +
                    rawElevation[right] * 0.15
                );
            }
        }, (p) => onProgress?.(0.33 + p * 0.33, "Phase 2: Continental Diffusion"));

        // Pass 3: Final Mapping
        await this.processChunks(this.height, (y) => {
            for (let x = 0; x < this.width; x++) {
                const idx = y * this.width + x;
                const lat = 1.0 - Math.abs((y / this.height) - 0.5) * 2;
                const e = diffusedElevation[idx];

                Noise.seed = seedM;
                let m = Noise.get2D(x, y, 60.0, 4, this.width, this.height);

                Noise.seed = seedT;
                let t_noise = Noise.get2D(x, y, 100.0, 3, this.width, this.height);
                const latFactor = Math.sin(lat * Math.PI * 0.5);
                const elevationDrop = e > 0.45 ? (e - 0.45) * 0.9 : 0;

                let t = (latFactor * 0.75) + (t_noise * 0.15) + (globalTemp - 0.5) - elevationDrop;
                t = Math.max(0, Math.min(1, t));

                this.mapData[idx] = this.determineAdvancedBiome(e, m, t);
                this.tempData[idx] = t;
                this.humidityData[idx] = m;

                Noise.seed = seedR;
                let rNoise = Noise.get2D(x, y, 25.0, 3, this.width, this.height);
                this.resourceData[idx] = this.generateClusteredResource(this.mapData[idx], e, m, rNoise);
            }
        }, (p) => onProgress?.(0.66 + p * 0.34, "Phase 3: Biome Distribution"));

        this.isGenerating = false;
        console.log("Grand Strategy World Generated Successfully.");
    },

    processChunks: async function (total, processFn, progressFn) {
        const chunkSize = 16; // Process 16 rows at a time
        for (let i = 0; i < total; i += chunkSize) {
            const end = Math.min(i + chunkSize, total);
            for (let row = i; row < end; row++) {
                processFn(row);
            }
            progressFn(end / total);
            // Yield to browser
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    },

    determineAdvancedBiome: function (e, m, t) {
        if (e < 0.28) return this.Biomes.OCEAN;
        if (e < 0.32) return this.Biomes.MEDITERRANEAN;
        if (e > 0.82) return this.Biomes.ALPINE;

        if (t < 0.2) return this.Biomes.TUNDRA;
        if (t < 0.35) return this.Biomes.TAIGA;

        if (t > 0.7) {
            if (m < 0.35) return this.Biomes.DESERT;
            if (m > 0.75) return this.Biomes.TROPICAL_RAINFOREST;
            return this.Biomes.TROPICAL_SAVANNA;
        }

        if (m < 0.4) return this.Biomes.TEMPERATE_GRASSLAND;
        if (m < 0.7) return this.Biomes.TEMPERATE_DECIDUOUS_FOREST;
        return this.Biomes.TEMPERATE_CONIFEROUS_FOREST;
    },

    generateClusteredResource: function (biome, e, h, rNoise) {
        if (rNoise < 0.65) return this.Resources.NONE;

        const rand = Math.random();
        if (biome === this.Biomes.OCEAN) {
            if (rand < 0.2) return this.Resources.OIL;
            if (rand < 0.5) return this.Resources.FOOD;
            return this.Resources.NONE;
        }

        if (biome === this.Biomes.ALPINE || biome === this.Biomes.TUNDRA) {
            if (rand < 0.6) return this.Resources.IRON;
            if (rand < 0.2) return this.Resources.GOLD;
            return this.Resources.NONE;
        }

        if (biome === this.Biomes.TROPICAL_RAINFOREST || biome === this.Biomes.TEMPERATE_DECIDUOUS_FOREST) {
            if (rand < 0.8) return this.Resources.TIMBER;
            if (rand < 0.1) return this.Resources.RARE;
            return this.Resources.NONE;
        }

        if (biome === this.Biomes.TEMPERATE_GRASSLAND || biome === this.Biomes.TROPICAL_SAVANNA) {
            return this.Resources.FOOD;
        }

        if (biome === this.Biomes.DESERT) {
            if (rand < 0.6) return this.Resources.OIL;
            return this.Resources.NONE;
        }

        return this.Resources.NONE;
    }
};
