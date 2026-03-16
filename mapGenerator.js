// ============================================================
// PLANETARY SIMULATION ENGINE — Pixel Empires World Generator
// Pipeline:
//   1. Tectonic Plates (Voronoi + boundary detection)
//   2. Base Elevation  (plate-driven + ridged noise)
//   3. Hydraulic Erosion
//   4. Ocean Level + Continental Shelves
//   5. Atmospheric Circulation (3-cell wind model)
//   6. Temperature (latitude + elevation + ocean)
//   7. Precipitation (wind transport + orographic)
//   8. River Flow Accumulation
//   9. Biome Classification (Whittaker)
//   10. Geology-based Resources
// ============================================================

const MapGenerator = {
    // --- Public data arrays ---
    width: 4096,
    height: 2304,
    mapData: null,        // Int32Array  — biome IDs
    elevData: null,       // Float32Array— 0..1 normalized elevation
    tempData: null,       // Float32Array— 0..1 temperature
    rainData: null,       // Float32Array— 0..1 precipitation
    moistureData: null,   // Float32Array— 0..1 soil moisture
    avgMoistureData: null, // Float32Array— rolling avg moisture
    _avgMoistureIdx: 0,   // Optimization: current pixel for staggered update
    riverData: null,      // Float32Array— flow accumulation
    windX: null,          // Float32Array— horizontal wind component
    windY: null,          // Float32Array— vertical wind component
    resourceData: null,   // Int8Array   — resource IDs
    plateData: null,      // Int32Array  — plate IDs
    lod1: null,
    lod2: null,
    isGenerating: false,
    lastEcoUpdate: 0,
    ecoUpdateInterval: 10000, // 10 seconds
    SEA_LEVEL: 0.55,
    // Scientific constants provided by user
    PLATE_THICKNESS_KM: 100,
    AVG_SEA_DEPTH_KM: 3.68,

    Biomes: {
        DEEP_OCEAN: 0, OCEAN: 1, SHELF: 2, BEACH: 3,
        TROPICAL_RAINFOREST: 4, SAVANNA: 5, DESERT: 6, MEDITERRANEAN: 7,
        TEMPERATE_GRASSLAND: 8, TEMPERATE_DECIDUOUS_FOREST: 9, TEMPERATE_CONIFEROUS_FOREST: 10,
        TAIGA: 11, TUNDRA: 12, ALPINE: 13, SNOW_PEAK: 14,
        LAKE: 15, SEA_ICE: 16, MARSH: 17, STEPPE: 18, SHRUBLAND: 19, GLACIER: 20, RIVER: 21
    },

    Resources: { NONE: 0, FOOD: 1, IRON: 2, TIMBER: 3, GOLD: 4, OIL: 5, RARE: 6, COAL: 7 },

    // ============================================================
    // MAIN ENTRY POINT
    // ============================================================
    generate: async function (options, onProgress) {
        if (this.isGenerating) return;
        this.isGenerating = true;

        const W = this.width = options?.width || 4096;
        const H = this.height = options?.height || 2304;
        const continentCount = Math.max(1, Math.min(100, options?.continentCount || 4));
        const numOceanicExtra = continentCount + 4;
        const globalTempBias = (options?.globalTemp ?? 0.45) - 0.45;
        const genMode = options?.genMode || 'realistic';
        this.SEA_LEVEL = options?.seaLevel ?? 0.50;
        const uplift = options?.continentalUplift ?? 0.6;
        this.genOptions = options; // Store for internal use

        // Allocate all data buffers
        this.elevData = new Float32Array(W * H);
        this.tempData = new Float32Array(W * H);
        this.rainData = new Float32Array(W * H);
        this.moistureData = new Float32Array(W * H);
        this.avgMoistureData = new Float32Array(W * H);
        this.riverData = new Float32Array(W * H);
        this.mapData = new Int32Array(W * H);
        this.resourceData = new Int8Array(W * H);
        this.plateData = new Int32Array(W * H);
        this.soilMoistureData = new Float32Array(W * H);
        this.groundwaterData = new Float32Array(W * H);
        this.runoffData = new Float32Array(W * H);
        this.soilTypeData = new Uint8Array(W * H);
        this.infiltrationRateData = new Float32Array(W * H);
        this.fieldCapacityData = new Float32Array(W * H);
        this.percolationRateData = new Float32Array(W * H);
        this.lakes = [];

        const rng = this._makeRng(this._hashSeed(options?.seed || Date.now().toString()));

        // ── Stage 1: Tectonic Plates ─────────────────────────────
        onProgress?.(0.0, "🌍 Splitting tectonic plates...");
        const plates = this._generatePlates(continentCount, numOceanicExtra, rng, uplift);
        await this._assignPlates(plates, rng);
        await this._yield();

        // ── Stage 2: Elevation ───────────────────────────────────
        onProgress?.(0.08, "⛰️ Building terrain...");
        if (genMode === 'perlin') {
            await this._buildElevationSimple(rng, onProgress);
        } else {
            await this._buildElevation(plates, rng, (p) =>
                onProgress?.(0.08 + p * 0.17, "⛰️ Sculpting terrain..."));
        }

        onProgress?.(0.12, "⛰️ Creating geological base...");
        this._generateSoilTypes(rng);

        // ── Stage 3: Hydraulic Erosion ───────────────────────────
        // Skip erosion in simple mode for speed
        if (genMode === 'realistic') {
            onProgress?.(0.25, "💧 Eroding terrain...");
            await this._hydraulicErosion(rng, (p) =>
                onProgress?.(0.25 + p * 0.10, "💧 Hydraulic erosion..."));
        }

        // ── Stage 4: Ocean Level ─────────────────────────────────
        onProgress?.(0.35, "🌊 Flooding ocean basins...");
        this._normalizeElevation();

        // ── Stage 5-8: Two-Pass Hydrological Loop ────────────────
        // PASS 1: Convergence (Oceans only)
        onProgress?.(0.38, "🌬️ Atmospheric convergence...");
        await this._simulateClimate(globalTempBias, (p) =>
            onProgress?.(0.38 + p * 0.10, "🌪️ Climate Stage 1..."), 200);

        onProgress?.(0.48, "🏞️ Seeding rivers...");
        await this._computeRivers((p) =>
            onProgress?.(0.48 + p * 0.02, "🏞️ River flow..."));

        await this._fillLakes((p) =>
            onProgress?.(0.50 + p * 0.02, "💧 Basin filling..."));

        // PASS 2: Refinement (Oceans + Rivers + Lakes feedback)
        onProgress?.(0.52, "🌪️ Hydrological refinement...");
        await this._simulateClimate(globalTempBias, (p) =>
            onProgress?.(0.52 + p * 0.10, "🌪️ Climate Stage 2..."), 200);

        onProgress?.(0.62, "🌊 Finalizing hydrology...");
        await this._computeRivers((p) =>
            onProgress?.(0.62 + p * 0.02, "🏞️ River refinement..."));

        await this._fillLakes((p) =>
            onProgress?.(0.64 + p * 0.02, "💧 Hydrological polish..."));

        onProgress?.(0.68, "🌍 Balancing water basins...");
        await this._hydrologicalBalance();

        this.avgMoistureData.set(this.moistureData);

        onProgress?.(0.66, "🏜️ Weathering landscape...");
        await this._landscapeRefinement((p) =>
            onProgress?.(0.66 + p * 0.02, "🏜️ Natural erosion..."));

        onProgress?.(0.68, "🌿 Classifying biomes...");
        await this._classifyBiomes((p) =>
            onProgress?.(0.68 + p * 0.12, "🌿 Biome distribution..."));

        onProgress?.(0.80, "🔍 Detecting lake regions...");
        await this._detectLakes();

        onProgress?.(0.82, "⚒️ Seeding resources...");
        this._placeResources(plates, rng);

        onProgress?.(0.85, "🔧 Building render cache...");
        await this._generateLODs((p) =>
            onProgress?.(0.85 + p * 0.15, "🔧 Optimizing view..."));

        this.isGenerating = false;
        this.lastEcoUpdate = performance.now();
        onProgress?.(1.0, "✅ World ready.");
    },

    updateEcologicalSimulation: async function (dt) {
        if (this.isGenerating || !this.mapData) return;
        this.lastEcoUpdate -= dt;
        if (this.lastEcoUpdate <= 0) {
            this.lastEcoUpdate = this.ecoUpdateInterval;
            await this._simulateClimate((this.genOptions?.globalTemp ?? 0.45) - 0.45, () => { }, 10, true);
            if (typeof Renderer !== 'undefined') Renderer.needsCacheUpdate = true;
        }
    },

    _simulateClimate: async function (globalBias, onProgress, iterations = 200, isUpdate = false) {
        const fullW = this.width, fullH = this.height;
        const SL = this.SEA_LEVEL;
        const LAKE_ID = 15;

        // --- GRID SCALING (Performance Grid) ---
        const W = 1024, H = 576;
        const invW = 1 / W, invH = 1 / H, size = W * H;

        const lowEd = new Float32Array(size), lowIsWater = new Uint8Array(size), lowIsLake = new Uint8Array(size);
        const lowSoil = new Float32Array(size), lowGW = new Float32Array(size);
        const lowFC = new Float32Array(size), lowIR = new Float32Array(size), lowPR = new Float32Array(size);
        const lowSlope = new Float32Array(size);

        const ed = this.elevData, rv = this.riverData, md = this.mapData, sm = this.soilMoistureData;
        const gw = this.groundwaterData, fc = this.fieldCapacityData, ir = this.infiltrationRateData, pr = this.percolationRateData;

        for (let y = 0; y < H; y++) {
            const fy = Math.floor(y * (fullH / H));
            const yOff = y * W;
            for (let x = 0; x < W; x++) {
                const fx = Math.floor(x * (fullW / W));
                const fIdx = fy * fullW + fx, idx = yOff + x;
                lowEd[idx] = ed[fIdx];
                const isLake = (md && md[fIdx] === LAKE_ID);
                lowIsWater[idx] = (ed[fIdx] < SL || isLake || (rv && rv[fIdx] > 0.4)) ? 1 : 0;
                lowIsLake[idx] = isLake ? 1 : 0;
                lowSoil[idx] = sm ? sm[fIdx] : 0.12;
                lowGW[idx] = gw ? gw[fIdx] : 0.05;
                lowFC[idx] = fc ? fc[fIdx] : 0.6;
                lowIR[idx] = ir ? ir[fIdx] : 0.4;
                lowPR[idx] = pr ? pr[fIdx] : 0.2;

                // Approximate slope for runoff
                const fx2 = (fx + 1) % fullW, fy2 = Math.min(fullH - 1, fy + 1);
                const sX = ed[fy * fullW + fx2] - ed[fIdx];
                const sY = ed[fy2 * fullW + fx] - ed[fIdx];
                lowSlope[idx] = Math.sqrt(sX * sX + sY * sY) * 10;
            }
        }

        const edX = new Float32Array(size), edY = new Float32Array(size);
        for (let y = 0; y < H; y++) {
            const yOff = y * W, nY = Math.max(0, y - 1) * W, sY = Math.min(H - 1, y + 1) * W;
            for (let x = 0; x < W; x++) {
                const i = yOff + x, wX = yOff + ((x - 1 + W) % W), eX = yOff + ((x + 1) % W);
                edX[i] = (lowEd[eX] - lowEd[wX]) * 0.5;
                edY[i] = (lowEd[sY + x] - lowEd[nY + x]) * 0.5;
            }
        }

        const T = new Float32Array(size).fill(0.35), T_new = new Float32Array(size);
        const Q = new Float32Array(size).fill(0.12), Q_new = new Float32Array(size);
        const U = new Float32Array(size), V = new Float32Array(size), U_new = new Float32Array(size), V_new = new Float32Array(size);
        const Runoff = new Float32Array(size), Cloud = new Float32Array(size), Cloud_new = new Float32Array(size);
        const Ts = new Float32Array(size).fill(0.35), P = new Float32Array(size);
        const AccumRain = new Float32Array(size);

        if (isUpdate && this.tempData && this.moistureData) {
            for (let y = 0; y < H; y++) {
                const fy = Math.floor(y * (fullH / H));
                for (let x = 0; x < W; x++) {
                    const fx = Math.floor(x * (fullW / W));
                    const fIdx = fy * fullW + fx, idx = y * W + x;
                    T[idx] = this.tempData[fIdx] || 0.35;
                    Q[idx] = this.moistureData[fIdx] || 0.12;
                    Ts[idx] = T[idx];
                    if (this.windX) U[idx] = this.windX[fIdx] || 0;
                    if (this.windY) V[idx] = this.windY[fIdx] || 0;
                }
            }
        }

        const S0_BASE = 0.55, STEFAN = 0.18, H_FLUX = 0.12, L_EVAP = 0.35, LAPSE = 0.65, ADVECTION_DT = 6.0, P_GRAD_FORCE = 4.8;
        const Q_DIFF = 0.08, CLOUD_DIFF = 0.04, RAIN_DRAIN = 0.12, BASEFLOW_COEFF = 0.005;

        const bilinearSample = (arr, x, y) => {
            const gx = (x % W + W) % W;
            const gy = Math.max(0, Math.min(H - 1, y));
            const x1 = Math.floor(gx), x2 = (x1 + 1) % W, fx = gx - x1;
            const y1 = Math.floor(gy), y2 = Math.min(H - 1, y1 + 1), fy = gy - y1;
            const v11 = arr[y1 * W + x1], v21 = arr[y1 * W + x2];
            const v12 = arr[y2 * W + x1], v22 = arr[y2 * W + x2];
            return (v11 * (1 - fx) + v21 * fx) * (1 - fy) + (v12 * (1 - fx) + v22 * fx) * fy;
        };

        for (let step = 0; step < iterations; step++) {
            // --- 1. Thermodynamic & Wind Physics ---
            for (let y = 0; y < H; y++) {
                const lat = (y * invH - 0.5) * 2;
                const solar = Math.max(0, Math.cos(lat * Math.PI * 0.5)) * S0_BASE * 1.5 + globalBias;
                const uCell = Math.sin(3 * Math.PI * lat) * 0.85;
                const vCell = Math.cos(Math.PI * lat) * 0.35;
                const yOff = y * W;

                for (let x = 0; x < W; x++) {
                    const i = yOff + x, isWater = lowIsWater[i];
                    const C = isWater ? 1.8 : 0.45, albedo = isWater ? 0.07 : (lowEd[i] > 0.82 ? 0.75 : 0.16);
                    const heatFlux = (solar * (1 - albedo) - STEFAN * (Math.pow(Ts[i], 4)) - H_FLUX * (Ts[i] - T[i])) / C;
                    Ts[i] = Math.max(0, Math.min(10, (Ts[i] + heatFlux) || 0.35));

                    P[i] = 1.0 - T[i] * 0.5 - lowEd[i] * 0.3;
                    const rX = x * 0.02 + step * 0.05, rY = y * 0.02;
                    const jitterU = (Math.sin(rX) * Math.cos(rY)) * 0.12, jitterV = (Math.cos(rX) * Math.sin(rY)) * 0.12;
                    U[i] = U[i] * 0.95 + (uCell + jitterU) * 0.05;
                    V[i] = V[i] * 0.95 + (vCell + jitterV) * 0.05;
                }
            }

            // --- 2. Pressure & Diffusion (Wind Update) ---
            for (let i = 0; i < size; i++) {
                const x = i % W, y = Math.floor(i / W), yOff = y * W;
                const w = yOff + (x - 1 + W) % W, e = yOff + (x + 1) % W, n = Math.max(0, y - 1) * W, s = Math.min(H - 1, y + 1) * W;
                U_new[i] = U[i] - (P[e] - P[w]) * 0.5 * P_GRAD_FORCE;
                V_new[i] = V[i] - (P[s + x] - P[n + x]) * 0.5 * P_GRAD_FORCE;
                // Tiny diffusion to prevent grid locking
                U_new[i] = (U_new[i] * 4 + U[w] + U[e] + U[n + x] + U[s + x]) / 8;
                V_new[i] = (V_new[i] * 4 + V[w] + V[e] + V[n + x] + V[s + x]) / 8;
            }
            U.set(U_new); V.set(V_new);

            // --- 3. Fluid Advection (Double Buffered, Bilinear) ---
            for (let y = 0; y < H; y++) {
                const yOff = y * W, n = Math.max(0, y - 1) * W, s = Math.min(H - 1, y + 1) * W;
                const lat = (y * invH - 0.5) * 2;
                const solar = Math.max(0, Math.cos(lat * Math.PI * 0.5)) * S0_BASE + globalBias;

                for (let x = 0; x < W; x++) {
                    const i = yOff + x, w = yOff + (x - 1 + W) % W, e = yOff + (x + 1) % W;
                    const sx = x - U[i] * ADVECTION_DT, sy = y - V[i] * ADVECTION_DT;

                    let srcT = bilinearSample(T, sx, sy);
                    let srcQ = bilinearSample(Q, sx, sy);
                    let srcC = bilinearSample(Cloud, sx, sy);

                    // Local Diffusion for T and Q
                    srcT += (T[n + x] + T[s + x] + T[w] + T[e] - 4 * T[i]) * 0.02;
                    srcQ += (Q[n + x] + Q[s + x] + Q[w] + Q[e] - 4 * Q[i]) * Q_DIFF;
                    srcC += (Cloud[n + x] + Cloud[s + x] + Cloud[w] + Cloud[e] - 4 * Cloud[i]) * CLOUD_DIFF;

                    // --- CALIBRATED THERMODYNAMICS ---
                    const isWater = lowIsWater[i];
                    const albedo = isWater ? 0.08 : (lowEd[i] > 0.82 ? 0.80 : 0.18);

                    // Surface temp follows solar flux minus altitude cooling (baseline)
                    let targetTs = solar * (1.0 - albedo) * 1.5;
                    // Altitude cooling (Lapse Rate) - roughly 0.65 drop over full elevation (normalized)
                    targetTs -= lowEd[i] * LAPSE;

                    // Evaporative cooling (Negative feedback) - high moisture reduces surface temp
                    const evapFactor = (srcQ * 0.4 + (isWater ? 0.6 : 0));
                    const evapCooling = evapFactor * L_EVAP * 0.5;
                    targetTs -= evapCooling;

                    // Pull current surface temp toward target
                    Ts[i] = Ts[i] * 0.90 + Math.max(0, targetTs) * 0.10;

                    // Air temperature (srcT) pulled toward Surface Temp (Ts)
                    const thermal = H_FLUX * (Ts[i] - srcT) - (U[i] * edX[i] + V[i] * edY[i]) * 0.02;
                    T_new[i] = Math.max(0, Math.min(1.0, srcT + thermal));

                    // --- Hydrological Logic ---
                    const qSat = Math.exp(Math.min(10, T_new[i] * 2.5)) * 0.18;
                    const cond = Math.max(0, srcQ - qSat) * 0.72;
                    let rain = cond + (srcC * RAIN_DRAIN);

                    if (!isWater) {
                        const interception = rain * (lowSoil[i] * 0.3); rain -= interception;
                        const infiltration = Math.min(rain, lowIR[i] * 0.2); rain -= infiltration;
                        lowSoil[i] = Math.max(0, lowSoil[i] + infiltration);
                        const saturation = lowSoil[i] / Math.max(0.01, lowFC[i]);
                        let surfRunoff = rain + Math.max(0, lowSoil[i] - lowFC[i]);
                        lowSoil[i] = Math.min(lowSoil[i], lowFC[i]);
                        surfRunoff *= (0.5 + 0.5 * saturation) * (1 + lowSlope[i]);
                        Runoff[i] = Runoff[i] * 0.9 + surfRunoff * 0.1;
                        const recharge = Math.max(0, lowSoil[i] - lowFC[i] * 0.7) * (lowPR[i] || 0.1) * 0.1;
                        lowSoil[i] -= recharge; lowGW[i] = Math.max(0, lowGW[i] + recharge);
                        const baseflow = lowGW[i] * BASEFLOW_COEFF;
                        lowGW[i] -= baseflow; Runoff[i] += baseflow;
                    }

                    const waterFraction = isWater ? (lowIsLake[i] ? 0.75 : 1.15) : (lowSoil[i] * 0.4 + (Runoff[i] > 0.1 ? 0.3 : 0));
                    const evap = waterFraction * Math.exp(Math.min(10, T_new[i] * 2.1)) * 0.025;
                    // Additional surface cooling from realized evaporation
                    Ts[i] -= evap * L_EVAP * 0.2;
                    if (!isWater) lowSoil[i] = Math.max(0, lowSoil[i] - evap * 0.02);

                    Q_new[i] = Math.max(0, Math.min(1.0, srcQ + evap - cond));
                    Cloud_new[i] = Math.max(0, Math.min(1.0, (srcC * 0.98 + cond) * (1.0 - RAIN_DRAIN)));
                    if (Number.isFinite(cond)) AccumRain[i] += cond;
                }
            }
            T.set(T_new); Q.set(Q_new); Cloud.set(Cloud_new);

            if (step % 20 === 0) { onProgress(step / iterations); await this._yield(); }
        }

        // --- Final Smoothing Pass (Final stabilization for upscaling) ---
        const smoothField = (arr) => {
            const out = new Float32Array(arr.length);
            for (let y = 0; y < H; y++) {
                const yOff = y * W, n = Math.max(0, y - 1) * W, s = Math.min(H - 1, y + 1) * W;
                for (let x = 0; x < W; x++) {
                    const i = yOff + x, w = yOff + (x - 1 + W) % W, e = yOff + (x + 1) % W;
                    out[i] = (arr[i] * 4 + arr[w] + arr[e] + arr[n + x] + arr[s + x]) / 8;
                }
            }
            return out;
        };
        const sT = smoothField(T), sQ = smoothField(Q), sR = smoothField(Runoff);

        if (!this.windX) this.windX = new Float32Array(fullW * fullH);
        if (!this.windY) this.windY = new Float32Array(fullW * fullH);
        if (!this.tempData) this.tempData = new Float32Array(fullW * fullH);
        if (!this.moistureData) this.moistureData = new Float32Array(fullW * fullH);
        if (!this.rainData) this.rainData = new Float32Array(fullW * fullH);

        for (let y = 0; y < fullH; y++) {
            const gy = (y / (fullH - 1)) * (H - 1), y1 = Math.floor(gy), y2 = Math.min(H - 1, y1 + 1), fy = gy - y1;
            for (let x = 0; x < fullW; x++) {
                const gx = (x / fullW) * W, x1 = Math.floor(gx), x2 = (x1 + 1) % W, fx = gx - x1, i = y * fullW + x;
                const bilerp = (arr) => (arr[y1 * W + x1] * (1 - fx) + arr[y1 * W + x2] * fx) * (1 - fy) + (arr[y2 * W + x1] * (1 - fx) + arr[y2 * W + x2] * fx) * fy;
                this.tempData[i] = bilerp(sT); this.moistureData[i] = bilerp(sQ);

                // Average the accumulated rain over iterations
                const rAvg = bilerp(AccumRain) / Math.max(1, iterations);
                this.rainData[i] = isUpdate ? rAvg : (Math.log10(1 + rAvg * 200) / 2.5) * 4000;

                this.windX[i] = bilerp(U); this.windY[i] = bilerp(V);
                if (sm) sm[i] = bilerp(lowSoil);
                if (gw) gw[i] = bilerp(lowGW);
                if (this.runoffData) this.runoffData[i] = bilerp(sR);
            }
            if (y % 500 === 0) await this._yield();
        }

        if (!isUpdate) {
            for (let pass = 0; pass < 2; pass++) {
                const smoothRain = new Float32Array(fullW * fullH);
                for (let y = 0; y < fullH; y++) {
                    const yOff = y * fullW, n = Math.max(0, y - 1) * fullW, s = Math.min(fullH - 1, y + 1) * fullW;
                    for (let x = 0; x < fullW; x++) {
                        const i = yOff + x, w = yOff + (x - 1 + fullW) % fullW, e = yOff + (x + 1) % fullW;
                        smoothRain[i] = (this.rainData[i] * 4 + (this.rainData[n + x] + this.rainData[s + x] + this.rainData[w] + this.rainData[e]) * 2 +
                            (this.rainData[n + ((x - 1 + fullW) % fullW)] + this.rainData[n + ((x + 1) % fullW)] +
                                this.rainData[s + ((x - 1 + fullW) % fullW)] + this.rainData[s + ((x + 1) % fullW)])) / 16;
                    }
                }
                this.rainData.set(smoothRain);
            }
        }
    },

    _hydrologicalBalance: async function () {
        const fullW = this.width, fullH = this.height, md = this.mapData, rd = this.riverData;
        const rain = this.rainData, temp = this.tempData, LAKE_ID = 15, STEPPE_ID = 18;
        for (let i = 0; i < md.length; i++) {
            if (md[i] === LAKE_ID) {
                const budget = rain[i] + (rd ? rd[i] : 0) * 1500 - Math.exp(temp[i] * 2.1) * 600;
                if (budget < -300 && Math.random() < 0.4) md[i] = STEPPE_ID;
            }
        }
        await this._yield();
    },

    // ============================================================
    // STAGE 1: TECTONIC PLATES
    // ============================================================
    _generatePlates: function (continentCount, numOceanic, rng, uplift) {
        const W = this.width, H = this.height;
        const plates = [];
        const totalPlates = continentCount + numOceanic;

        for (let i = 0; i < totalPlates; i++) {
            const isContinental = i < continentCount;
            plates.push({
                id: i + 1,
                cx: rng() * W, cy: rng() * H,
                isOceanic: !isContinental,
                weight: isContinental ? (1.5 + rng() * 2.0) : (0.5 + rng() * 1.0),
                vx: (rng() - 0.5) * 1.2, vy: (rng() - 0.5) * 1.2,
                rotX: rng() * W, rotY: rng() * H, omega: (rng() - 0.5) * 0.1,
                baseElev: isContinental ? (uplift + rng() * 0.1) : (0.15 + rng() * 0.05),
                cells: []
            });
        }

        for (let pass = 0; pass < 1; pass++) {
            const centers = plates.map(p => ({ x: p.cx, y: p.cy, count: 0, sx: 0, sy: 0 }));
            for (let y = 0; y < H; y += 20) {
                for (let x = 0; x < W; x += 20) {
                    let best = Infinity, bestIdx = 0;
                    for (let p = 0; p < totalPlates; p++) {
                        const dx = x - centers[p].x, dy = y - centers[p].y;
                        const d = (dx * dx + dy * dy) / (plates[p].weight * plates[p].weight);
                        if (d < best) { best = d; bestIdx = p; }
                    }
                    centers[bestIdx].sx += x; centers[bestIdx].sy += y; centers[bestIdx].count++;
                }
            }
            for (let i = 0; i < totalPlates; i++) {
                if (centers[i].count > 0) {
                    plates[i].cx = (plates[i].cx + centers[i].sx / centers[i].count) * 0.5;
                    plates[i].cy = (plates[i].cy + centers[i].sy / centers[i].count) * 0.5;
                }
            }
        }
        return plates;
    },

    _assignPlates: async function (plates, rng) {
        const W = this.width, H = this.height, pd = this.plateData, N = plates.length;
        for (let y = 0; y < H; y++) {
            const latScale = Math.cos((y / H - 0.5) * Math.PI);
            for (let x = 0; x < W; x++) {
                let best = Infinity, bestId = 0;
                for (let p = 0; p < N; p++) {
                    let dx = Math.abs(x - plates[p].cx);
                    if (dx > W * 0.5) dx = W - dx;
                    dx *= latScale;
                    const dy = y - plates[p].cy, d = (dx * dx + dy * dy) / (plates[p].weight * plates[p].weight);
                    if (d < best) { best = d; bestId = plates[p].id; }
                }
                pd[y * W + x] = bestId;
            }
            if (y % 100 === 0) await this._yield();
        }
    },

    _buildElevationSimple: async function (rng, onProgress) {
        const W = this.width, H = this.height, ed = this.elevData;
        const sNoise = rng() * 9999, sDetail = rng() * 9999;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                Noise.seed = sNoise;
                const base = Noise.get2D(x, y, 400 * (40 / (this.genOptions?.noiseScale || 40)), 4, W, H);
                Noise.seed = sDetail;
                const detail = Noise.get2D(x, y, 80 * (40 / (this.genOptions?.noiseScale || 40)), 4, W, H);
                ed[y * W + x] = (base * 0.7 + detail * 0.3) * 0.8 + 0.15;
            }
            if (y % 150 === 0) { onProgress(y / H); await this._yield(); }
        }
        onProgress(1);
    },

    _buildElevation: async function (plates, rng, onProgress) {
        const W = this.width, H = this.height, ed = this.elevData, N = plates.length;
        const sWarp1 = rng() * 9999, sWarp2 = rng() * 9999;
        const warpScale = W * 0.15;

        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                Noise.seed = sWarp1; const wx = Noise.get2D(x, y, 200, 4, W, H) * warpScale;
                Noise.seed = sWarp2; const wy = Noise.get2D(x + 500, y, 200, 4, W, H) * warpScale;
                const fx = x + wx, fy = y + wy;

                let d1 = Infinity, d2 = Infinity, p1 = null, p2 = null;
                const latScale = Math.cos((y / H - 0.5) * Math.PI);
                for (let i = 0; i < N; i++) {
                    const p = plates[i];
                    let dx = Math.abs(fx - p.cx); if (dx > W * 0.5) dx = W - dx;
                    dx *= latScale; const dy = fy - p.cy, d = (dx * dx + dy * dy) / (p.weight * p.weight);
                    if (d < d1) { d2 = d1; p2 = p1; d1 = d; p1 = p; }
                    else if (d < d2) { d2 = d; p2 = p; }
                }

                let base = p1.baseElev;
                if (y > H * 0.95) base += ((y - H * 0.95) / (H * 0.05)) * 0.06;

                const totalD = Math.sqrt(d1) + Math.sqrt(d2);
                const boundaryWeight = 1.0 - (Math.abs(Math.sqrt(d1) - Math.sqrt(d2)) / (totalD * 0.5));
                if (p2 && boundaryWeight > 0.1) {
                    let dx1 = fx - p1.rotX; if (dx1 > W * 0.5) dx1 -= W; else if (dx1 < -W * 0.5) dx1 += W;
                    const v1x = -p1.omega * (fy - p1.rotY), v1y = p1.omega * dx1;
                    let dx2 = fx - p2.rotX; if (dx2 > W * 0.5) dx2 -= W; else if (dx2 < -W * 0.5) dx2 += W;
                    const v2x = -p2.omega * (fy - p2.rotY), v2y = p2.omega * dx2;
                    const rvx = v2x - v1x, rvy = v2y - v1y;
                    let nx = p1.cx - p2.cx; if (nx > W * 0.5) nx -= W; else if (nx < -W * 0.5) nx += W;
                    const ny = p1.cy - p2.cy, nLen = Math.sqrt(nx * nx + ny * ny) || 1, bnx = nx / nLen, bny = ny / nLen;
                    const stressN = (rvx * bnx + rvy * bny), stressT = Math.abs(rvx * (-bny) + rvy * bnx);
                    const stressScale = 1.0 / (W * 0.1);
                    if (stressN > 0) base += stressN * boundaryWeight * 2.5 * stressScale;
                    else base += stressN * boundaryWeight * 0.8 * stressScale;
                    base += stressT * boundaryWeight * 0.3 * stressScale;
                }
                ed[y * W + x] = base;
            }
            if (y % 40 === 0) { onProgress(y / H); await this._yield(); }
        }
        onProgress(1);
    },

    _hydraulicErosion: async function (rng, onProgress) {
        const W = this.width, H = this.height, ed = this.elevData;
        const iterations = Math.min(200, Math.floor(W * H / 2000));
        for (let iter = 0; iter < iterations; iter++) {
            let x = Math.floor(rng() * W), y = Math.floor(rng() * H), water = 1.0, sediment = 0.0, vx = 0, vy = 0;
            for (let step = 0; step < 60; step++) {
                const idx = y * W + x; if (idx < 0 || idx >= ed.length) break;
                const nx = Math.min(W - 1, x + 1), px = Math.max(0, x - 1), ny = Math.min(H - 1, y + 1), py = Math.max(0, y - 1);
                const gx = (ed[y * W + nx] - ed[y * W + px]) * 0.5, gy = (ed[ny * W + x] - ed[py * W + x]) * 0.5;
                vx = vx * 0.8 - gx * 0.6; vy = vy * 0.8 - gy * 0.6;
                const vel = Math.sqrt(vx * vx + vy * vy) + 0.001; vx /= vel; vy /= vel;
                const capacity = Math.max(0, vel * water * 0.3);
                if (sediment > capacity) { ed[idx] += 0.3 * (sediment - capacity); sediment = capacity; }
                else { const erosion = Math.min((capacity - sediment) * 0.3, 0.02); ed[idx] = Math.max(0, ed[idx] - erosion); sediment += erosion; }
                x = (Math.round(x + vx) + W) % W; y = Math.max(0, Math.min(H - 1, Math.round(y + vy)));
                water *= 0.99; if (water < 0.001) break;
            }
            if (iter % 20 === 0) { onProgress(iter / iterations); await this._yield(); }
        }
        onProgress(1);
    },

    _normalizeElevation: function () {
        const ed = this.elevData; let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < ed.length; i++) { if (ed[i] < lo) lo = ed[i]; if (ed[i] > hi) hi = ed[i]; }
        const range = hi - lo || 1;
        for (let i = 0; i < ed.length; i++) ed[i] = (ed[i] - lo) / range;
    },

    updateAverageMoisture: function () {
        if (!this.moistureData || !this.avgMoistureData) return;
        const md = this.moistureData, amd = this.avgMoistureData, batchSize = 300000, start = this._avgMoistureIdx, end = Math.min(md.length, start + batchSize);
        for (let i = start; i < end; i++) amd[i] = amd[i] * 0.997 + md[i] * 0.003;
        this._avgMoistureIdx = end >= md.length ? 0 : end;
    },

    _hydrologicalTerrain: function () {
        const W = this.width, H = this.height, ed = this.elevData, SL = this.SEA_LEVEL;
        const hEd = new Float32Array(ed.length); hEd.set(ed);
        for (let pass = 0; pass < 3; pass++) {
            let changed = false;
            for (let y = 1; y < H - 1; y++) {
                const yOff = y * W;
                for (let x = 0; x < W; x++) {
                    const i = yOff + x; if (hEd[i] < SL) continue;
                    const w = yOff + (x - 1 + W) % W, e = yOff + (x + 1) % W, n = i - W, s = i + W;
                    const m = Math.min(hEd[w], hEd[e], hEd[n], hEd[s]);
                    if (hEd[i] < m) { hEd[i] = m; changed = true; }
                }
            }
            if (!changed) break;
        }
        return hEd;
    },

    _enforceRiverConnectivity: async function (accum, hEd, threshold) {
        const W = this.width, H = this.height, rv = this.riverData, SL = this.SEA_LEVEL;
        const dx = [1, -1, 0, 0, 1, -1, 1, -1], dy = [0, 0, 1, -1, 1, -1, -1, 1];
        for (let i = 0; i < W * H; i++) {
            if (accum[i] > threshold && rv[i] > 0) {
                let curr = i;
                for (let step = 0; step < 30; step++) {
                    const x = curr % W, y = Math.floor(curr / W);
                    let bestNi = -1, maxS = -Infinity;
                    for (let d = 0; d < 8; d++) {
                        const nx = (x + dx[d] + W) % W, ny = y + dy[d];
                        if (ny >= 0 && ny < H) {
                            const ni = ny * W + nx; if (hEd[ni] < SL) { bestNi = -2; break; }
                            const s = hEd[curr] - hEd[ni]; if (s > maxS) { maxS = s; bestNi = ni; }
                        }
                    }
                    if (bestNi === -2 || bestNi === -1 || maxS <= 0 || rv[bestNi] > 0) break;
                    rv[bestNi] = Math.max(rv[bestNi], rv[curr] * 0.98); curr = bestNi;
                    if (accum[curr] > threshold) break;
                }
            }
        }
    },

    _computeRivers: async function (onProgress) {
        const W = this.width, H = this.height, rv = this.riverData, ed = this.elevData, rd = this.runoffData, SL = this.SEA_LEVEL;
        const hEd = this._hydrologicalTerrain(), land = [];
        for (let i = 0; i < ed.length; i++) if (ed[i] >= SL) land.push(i);
        land.sort((a, b) => hEd[b] - hEd[a]); await this._yield();

        const accum = new Float32Array(W * H);
        if (rd) for (let i = 0; i < W * H; i++) accum[i] = (rd[i] || 0) * 4.0;

        const dx = [1, -1, 0, 0, 1, -1, 1, -1], dy = [0, 0, 1, -1, 1, -1, -1, 1];
        for (let j = 0; j < land.length; j++) {
            const i = land[j], x = i % W, y = Math.floor(i / W), flow = accum[i];
            if (flow <= 0.0001) continue;
            let totalS = 0; const neighbors = [];
            for (let d = 0; d < 8; d++) {
                const nx = (x + dx[d] + W) % W, ny = y + dy[d];
                if (ny >= 0 && ny < H) {
                    const ni = ny * W + nx, s = hEd[i] - hEd[ni];
                    if (s > 0) { neighbors.push({ idx: ni, s: s }); totalS += s; }
                }
            }
            if (neighbors.length > 0) {
                for (const n of neighbors) accum[n.idx] += flow * (n.s / totalS);
            }
            if (j % 50000 === 0) { onProgress(j / land.length * 0.8); await this._yield(); }
        }

        rv.fill(0); const STREAM_T = 15.0, RIVER_T = 100.0;
        for (let i = 0; i < W * H; i++) {
            if (accum[i] > STREAM_T) {
                rv[i] = Math.sqrt(accum[i] / 500.0);
                if (accum[i] > RIVER_T) rv[i] = Math.max(rv[i], 0.75);
            }
        }
        await this._enforceRiverConnectivity(accum, hEd, STREAM_T);
        onProgress(1);
    },

    _detectLakes: async function () {
        const W = this.width, H = this.height, md = this.mapData, LAKE_ID = 15;
        const labels = new Int32Array(W * H).fill(0);
        let nextLabel = 1;
        const lakeRegistry = [];

        // Simple BFS Labeling
        for (let i = 0; i < md.length; i++) {
            if (md[i] === LAKE_ID && labels[i] === 0) {
                const label = nextLabel++;
                const stack = [i];
                labels[i] = label;
                let size = 0, sumX = 0, sumY = 0;

                while (stack.length > 0) {
                    const curr = stack.pop();
                    const cx = curr % W, cy = Math.floor(curr / W);
                    size++; sumX += cx; sumY += cy;

                    const neighbors = [
                        ((cx - 1 + W) % W) + cy * W,
                        ((cx + 1) % W) + cy * W,
                        cy > 0 ? curr - W : -1,
                        cy < H - 1 ? curr + W : -1
                        // Add diagonals for better connectivity
                    ];

                    for (const n of neighbors) {
                        if (n >= 0 && n < md.length && md[n] === LAKE_ID && labels[n] === 0) {
                            labels[n] = label;
                            stack.push(n);
                        }
                    }
                    if (size % 5000 === 0) await this._yield();
                }

                if (size > 5) {
                    lakeRegistry.push({
                        id: label,
                        area: size,
                        cx: sumX / size,
                        cy: sumY / size,
                        name: `Lake ${label}` // Placeholder for future naming
                    });
                }
            }
        }
        this.lakes = lakeRegistry;
    },

    _fillLakes: async function (onProgress) {
        const W = this.width, H = this.height, ed = this.elevData, rd = this.rainData, rv = this.riverData, SL = this.SEA_LEVEL, B = this.Biomes;
        for (let y = 0; y < H; y++) {
            if (y % 150 === 0) { onProgress(y / H); await this._yield(); }
            for (let x = 0; x < W; x++) {
                const idx = y * W + x; if (ed[idx] < SL) continue;
                const w = (x - 1 + W) % W, e = (x + 1) % W, n = y > 0 ? idx - W : idx, s = y < H - 1 ? idx + W : idx;
                if (ed[idx] <= ed[n] && ed[idx] <= ed[s] && ed[idx] <= ed[y * W + e] && ed[idx] <= ed[y * W + w]) {
                    // Increased threshold for lake forming to match scaled riverData
                    if (rd[idx] * 0.4 + rv[idx] * 2.0 > 1.2 - (ed[idx] * 0.5)) {
                        this.mapData[idx] = B.LAKE; ed[idx] = Math.min(ed[idx], SL + 0.01);
                    }
                }
            }
        }
        onProgress(1);
    },

    _hydrologicalBalance: async function () {
        const W = this.width, H = this.height, SL = this.SEA_LEVEL;
        const sm = this.soilMoistureData, gw = this.groundwaterData, fc = this.fieldCapacityData;
        const rv = this.riverData, md = this.mapData, B = this.Biomes;

        for (let i = 0; i < W * H; i++) {
            if (this.elevData[i] < SL) {
                sm[i] = 1.0; gw[i] = 1.0; continue;
            }
            // Ensure soil doesn't exceed capacity
            if (fc[i] > 0) sm[i] = Math.min(sm[i], fc[i]);

            // Lakes and Rivers keep soil saturated
            if (md[i] === B.LAKE || rv[i] > 0.6) {
                sm[i] = Math.max(sm[i], fc[i] * 0.9);
                gw[i] = Math.max(gw[i], 0.8);
            }
        }
    },

    _landscapeRefinement: async function (onProgress) {
        const W = this.width, H = this.height, ed = this.elevData, rv = this.riverData, SL = this.SEA_LEVEL;
        for (let y = 0; y < H; y++) {
            if (y % 150 === 0) { onProgress(y / H); await this._yield(); }
            for (let x = 0; x < W; x++) {
                const idx = y * W + x; let val = ed[idx];
                if (val > SL && rv[idx] > 0.1) val -= rv[idx] * 0.04;
                const w = (x - 1 + W) % W, e = (x + 1) % W, neighbors = [y * W + w, y * W + e, y > 0 ? idx - W : idx, y < H - 1 ? idx + W : idx];
                let nOcean = 0, avgElev = 0; for (const n of neighbors) { avgElev += ed[n]; if (ed[n] < SL) nOcean++; }
                if (nOcean > 0 && nOcean < 4) val = val * 0.6 + (avgElev / 4) * 0.4;
                ed[idx] = Math.max(0, Math.min(1, val));
            }
        }
    },

    _classifyBiomes: async function (onProgress) {
        const W = this.width, H = this.height, md = this.mapData, ed = this.elevData, td = this.tempData;
        const rain = this.rainData, rv = this.riverData, sm = this.soilMoistureData, B = this.Biomes, SL = this.SEA_LEVEL;
        for (let y = 0; y < H; y++) {
            const lat01 = y / (H - 1), poleDist = Math.abs(lat01 - 0.5) * 2, polar = Math.max(Math.max(0, (lat01 - 0.82) / 0.18), Math.max(0, (0.18 - lat01) / 0.18));
            for (let x = 0; x < W; x++) {
                const idx = y * W + x; if (md[idx] === B.LAKE) continue;
                const e = ed[idx], t = td[idx], m = sm[idx], flow = rv[idx];

                if (e < SL) {
                    if ((polar > 0.45 && e > SL - 0.08 && t < 0.18) || (polar > 0.70 && t < 0.10)) md[idx] = B.SEA_ICE;
                    else if (e < SL - 0.12) md[idx] = B.DEEP_OCEAN;
                    else if (e < SL - 0.04) md[idx] = B.OCEAN;
                    else md[idx] = B.SHELF;
                    continue;
                }
                if (e < SL + 0.015) { md[idx] = B.BEACH; continue; }
                if (poleDist > 0.96 || (lat01 > 0.82 && (e > 0.65 || t < 0.12)) || e > 0.90) { md[idx] = B.SNOW_PEAK; continue; }
                if (e > 0.78) { md[idx] = t < 0.20 ? B.SNOW_PEAK : B.ALPINE; continue; }

                if (t < 0.22) md[idx] = m > 0.65 ? B.GLACIER : (m > 0.35 ? B.TUNDRA : B.SNOW_PEAK);
                else if (t < 0.38) md[idx] = m > 0.55 ? B.TAIGA : (m > 0.35 ? B.SHRUBLAND : B.TUNDRA);
                else if (t < 0.68) {
                    if (m > 0.72) md[idx] = B.TEMPERATE_CONIFEROUS_FOREST; else if (m > 0.52) md[idx] = B.TEMPERATE_DECIDUOUS_FOREST;
                    else if (m > 0.32) md[idx] = B.TEMPERATE_GRASSLAND; else if (m > 0.20) md[idx] = B.SHRUBLAND;
                    else if (m > 0.10) md[idx] = B.STEPPE; else md[idx] = B.DESERT;
                } else if (t < 0.82) {
                    if (m > 0.78) md[idx] = B.TROPICAL_RAINFOREST; else if (m > 0.58) md[idx] = B.TEMPERATE_DECIDUOUS_FOREST;
                    else if (m > 0.38) md[idx] = B.SAVANNA; else if (m > 0.22) md[idx] = B.MEDITERRANEAN; else md[idx] = B.DESERT;
                } else { md[idx] = m > 0.65 ? B.TROPICAL_RAINFOREST : (m > 0.35 ? B.SAVANNA : B.DESERT); }

                if (flow > 0.5 && md[idx] === B.DESERT) md[idx] = B.SAVANNA;
                if (flow > 2.0 && e < SL + 0.08) md[idx] = B.MARSH;
                // Rasterize Rivers as water tiles
                if (flow > 1.2 && md[idx] !== B.LAKE && md[idx] !== B.SEA_ICE && e >= SL) {
                    md[idx] = B.RIVER;
                }
            }
            if (y % 100 === 0) { onProgress?.(y / H); await this._yield(); }
        }
        await this._cleanupBiomes(onProgress);
    },

    _cleanupBiomes: async function (onProgress) {
        const W = this.width, H = this.height, md = this.mapData, temp = new Int32Array(W * H);
        // Majority filter to remove tiny biome patches and choppy noise
        for (let pass = 0; pass < 1; pass++) {
            for (let y = 0; y < H; y++) {
                const yOff = y * W, n = Math.max(0, y - 1) * W, s = Math.min(H - 1, y + 1) * W;
                for (let x = 0; x < W; x++) {
                    const i = yOff + x, w = (x - 1 + W) % W, e = (x + 1) % W;
                    const counts = {};
                    const neighbors = [
                        md[i], md[i], // Self weight
                        md[n + x], md[s + x], md[yOff + w], md[yOff + e],
                        md[n + w], md[n + e], md[s + w], md[s + e]
                    ];
                    let maxCount = 0, majority = md[i];
                    for (const b of neighbors) {
                        counts[b] = (counts[b] || 0) + 1;
                        if (counts[b] > maxCount) { maxCount = counts[b]; majority = b; }
                    }
                    temp[i] = majority;
                }
                if (y % 500 === 0) await this._yield();
            }
            md.set(temp);
        }
    },

    _placeResources: function (plates, rng) {
        const W = this.width, H = this.height, res = this.resourceData, ed = this.elevData, md = this.mapData, B = this.Biomes, R = this.Resources, SL = this.SEA_LEVEL;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const idx = y * W + x, b = md[idx], e = ed[idx], r = rng();
                if (r > 0.92) {
                    if (b === B.DEEP_OCEAN || b === B.OCEAN) res[idx] = rng() < 0.6 ? R.OIL : R.FOOD;
                    else if (b === B.ALPINE || b === B.SNOW_PEAK) res[idx] = rng() < 0.5 ? R.IRON : (rng() < 0.6 ? R.GOLD : R.RARE);
                    else if (b === B.SHELF) res[idx] = R.FOOD;
                    else if (b === B.TROPICAL_RAINFOREST) res[idx] = rng() < 0.7 ? R.TIMBER : R.RARE;
                    else if (b === B.TEMPERATE_DECIDUOUS_FOREST || b === B.TAIGA) res[idx] = R.TIMBER;
                    else if (b === B.SAVANNA || b === B.TEMPERATE_GRASSLAND) res[idx] = R.FOOD;
                    else if (b === B.DESERT) res[idx] = rng() < 0.4 ? R.OIL : R.GOLD;
                    else if (e > SL + 0.10 && e < 0.70) res[idx] = rng() < 0.5 ? R.COAL : R.OIL;
                }
            }
        }
    },

    _generateLODs: async function (onProgress) {
        const W = this.width, H = this.height, w1 = Math.floor(W / 2), h1 = Math.floor(H / 2);
        this.lod1 = new Int32Array(w1 * h1);
        for (let y = 0; y < h1; y++) {
            for (let x = 0; x < w1; x++) this.lod1[y * w1 + x] = this.mapData[(y * 2) * W + (x * 2)];
            if (y % 80 === 0) { onProgress(y / h1 * 0.5); await this._yield(); }
        }
        const w2 = Math.floor(W / 4), h2 = Math.floor(H / 4);
        this.lod2 = new Int32Array(w2 * h2);
        for (let y = 0; y < h2; y++) {
            for (let x = 0; x < w2; x++) this.lod2[y * w2 + x] = this.mapData[(y * 4) * W + (x * 4)];
            if (y % 40 === 0) { onProgress(0.5 + y / h2 * 0.5); await this._yield(); }
        }
    },

    _hashSeed: function (str) {
        let hash = 5381; for (let i = 0; i < str.length; i++) hash = (hash * 33) ^ str.charCodeAt(i);
        return hash >>> 0;
    },

    _makeRng: function (seed) {
        let s = (seed || 1) >>> 0;
        return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 0xFFFFFFFF); };
    },

    _yield: function () { return new Promise(r => setTimeout(r, 0)); },

    _generateSoilTypes: function (rng) {
        const W = this.width, H = this.height, SL = this.SEA_LEVEL;
        const ed = this.elevData, st = this.soilTypeData, fc = this.fieldCapacityData;
        const ir = this.infiltrationRateData, pr = this.percolationRateData;

        for (let y = 0; y < H; y++) {
            const lat = Math.abs(y / (H - 1) - 0.5) * 2;
            const yOff = y * W;
            for (let x = 0; x < W; x++) {
                const i = yOff + x;
                const e = ed[i];
                if (e < SL) continue;

                const slopeX = ed[yOff + (x + 1) % W] - ed[yOff + (x - 1 + W) % W];
                const slopeY = ed[Math.min(H - 1, y + 1) * W + x] - ed[Math.max(0, y - 1) * W + x];
                const slope = Math.sqrt(slopeX * slopeX + slopeY * slopeY) * 50;

                // Simple CLORPT approximation
                let type = 1; // 0: Rock, 1: Sand, 2: Loam, 3: Silt, 4: Clay
                if (slope > 0.15) type = 0; // Rock
                else if (lat > 0.7 || lat < 0.1) {
                    type = e > SL + 0.15 ? 1 : 4; // High arid = sand, Low arid = clay?
                } else {
                    type = e < SL + 0.05 ? 3 : 2; // Lowlands = silt, elsewhere = loam
                }

                // Hard-coded physical properties (relative 0..1 units)
                // Sand: Low capacity, High infiltration
                // Clay: High capacity, Low infiltration
                // Loam: Balanced
                st[i] = type;
                switch (type) {
                    case 0: // Rock
                        fc[i] = 0.05; ir[i] = 0.02; pr[i] = 0.01; break;
                    case 1: // Sand
                        fc[i] = 0.25; ir[i] = 0.85; pr[i] = 0.60; break;
                    case 2: // Loam
                        fc[i] = 0.65; ir[i] = 0.45; pr[i] = 0.30; break;
                    case 3: // Silt
                        fc[i] = 0.75; ir[i] = 0.25; pr[i] = 0.20; break;
                    case 4: // Clay
                        fc[i] = 1.00; ir[i] = 0.08; pr[i] = 0.05; break;
                }
                // Add some noise
                fc[i] *= (0.9 + rng() * 0.2);
            }
        }
    }
};
