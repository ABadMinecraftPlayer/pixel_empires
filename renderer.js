const Renderer = {
    canvas: null,
    ctx: null,
    lodBuffers: { x1: null, x2: null, x4: null },
    needsCacheUpdate: true,
    mapMode: 'political',
    ecoLayers: {
        biomes: true,
        elevation: false,
        precip: false,
        temp: false,
        plates: false
    },
    camera: {
        x: 500,
        y: 500,
        zoom: 1.0,
        minZoom: 0.1,
        maxZoom: 20.0
    },

    BiomeColorsRGB: {
        // Ocean tiers
        0: [0, 26, 48], // Deep Ocean
        1: [0, 61, 92], // Ocean
        2: [26, 107, 135], // Shelf
        3: [232, 213, 160], // Beach
        // Land biomes
        4: [0, 77, 0], // Tropical Rainforest (Dark Green)
        5: [163, 201, 74], // Savanna (Yellow-Green)
        6: [230, 201, 106], // Desert (Yellow/Tan)
        7: [154, 175, 90], // Mediterranean
        8: [242, 230, 145], // Temperate Grassland (Light Yellow)
        9: [46, 139, 87], // Temperate Deciduous (Medium Green)
        10: [30, 92, 46], // Temperate Coniferous
        11: [47, 79, 79], // Taiga (Dark Bluish Green)
        12: [216, 191, 216], // Tundra (Light Purple/Pale Blue)
        13: [140, 140, 140], // Alpine
        14: [255, 255, 255], // Snow Peak (White)
        15: [43, 142, 189], // Lake (Bright Blue)
        16: [220, 235, 255],
        17: [80, 120, 90],   // Marsh
        18: [196, 185, 120], // Steppe
        19: [120, 140, 80],  // Shrubland
        20: [235, 245, 255], // Glacier
        21: [43, 162, 219],  // River (Vibrant Water Blue)
    },

    ResourceColors: {
        1: '#4caf50', 2: '#90a4ae', 3: '#795548', 4: '#ffd740', 5: '#37474f', 6: '#b3e5fc', 7: '#5d4037'
    },

    init: function () {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d', { alpha: false });
        this.lodBuffers.x1 = document.createElement('canvas');
        this.lodBuffers.x2 = document.createElement('canvas');
        this.lodBuffers.x4 = document.createElement('canvas');
        this.handleResize();
        window.addEventListener('resize', () => this.handleResize());
    },

    handleResize: function () {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
        this.calculateMinZoom();
    },

    calculateMinZoom: function () {
        if (!MapGenerator.width) return;
        // Allow map to fit entirely on screen
        const zoomX = this.canvas.width / MapGenerator.width;
        const zoomY = this.canvas.height / MapGenerator.height;
        this.camera.minZoom = Math.min(zoomX, zoomY) * 0.95; // 5% padding
        if (this.camera.zoom < this.camera.minZoom) this.camera.zoom = this.camera.minZoom;
    },

    setMapMode: function (mode) {
        this.mapMode = mode;
        this.needsCacheUpdate = true;
    },

    setEcoLayer: function (key, value) {
        if (this.ecoLayers.hasOwnProperty(key)) {
            this.ecoLayers[key] = value;
            this.needsCacheUpdate = true;
        }
    },

    _lerpColor: function (a, b, t) {
        return [
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t)
        ];
    },

    _getEcoBaseColor: function (i, biomeId) {
        const layers = this.ecoLayers;
        const B = MapGenerator.Biomes || {};

        // Start from biome map if enabled, otherwise dark neutral
        const isWater = (biomeId === B.OCEAN || biomeId === B.DEEP_OCEAN || biomeId === B.SHELF || biomeId === B.LAKE || biomeId === B.RIVER || biomeId === B.SEA_ICE);
        let rgb = (layers.biomes || isWater)
            ? (this.BiomeColorsRGB[biomeId] || [5, 10, 16])
            : [18, 22, 28];

        // Elevation overlay
        if (layers.elevation && MapGenerator.elevData) {
            const e = MapGenerator.elevData[i];
            const elevColor = this._lerpColor([20, 40, 20], [255, 255, 255], e);
            rgb = layers.biomes ? this._lerpColor(rgb, elevColor, 0.55) : elevColor;
        }

        // Precipitation overlay (Blue Gradient)
        if (layers.precip && MapGenerator.rainData) {
            const r = MapGenerator.rainData[i]; // roughly 0..4000 mm
            let rainColor;
            // Use shades of blue for a more traditional "water" feel
            if (r < 500) rainColor = this._lerpColor([220, 230, 255], [100, 180, 255], r / 500); // Very light blue to sky blue
            else if (r < 2000) rainColor = this._lerpColor([100, 180, 255], [0, 80, 200], (r - 500) / 1500); // Sky blue to deep blue
            else rainColor = this._lerpColor([0, 80, 200], [0, 20, 100], Math.min(1, (r - 2000) / 2000)); // Deep blue to navy
            rgb = (layers.biomes || layers.elevation) ? this._lerpColor(rgb, rainColor, 0.65) : rainColor;
        }

        // Temperature overlay
        if (layers.temp && MapGenerator.tempData) {
            const t = MapGenerator.tempData[i];
            const tempColor = this._lerpColor([80, 140, 255], [255, 120, 60], t);
            rgb = (layers.biomes || layers.elevation || layers.precip) ? this._lerpColor(rgb, tempColor, 0.50) : tempColor;
        }

        // Tectonic Plates overlay
        if (layers.plates && MapGenerator.plateData) {
            const plateId = MapGenerator.plateData[i];
            const pX = i % MapGenerator.width, pY = Math.floor(i / MapGenerator.height);
            // Simple edge detection for plates
            const east = MapGenerator.plateData[pY * MapGenerator.width + (pX + 1) % MapGenerator.width];
            const south = MapGenerator.plateData[Math.min(MapGenerator.height - 1, pY + 1) * MapGenerator.width + pX];
            if (east !== plateId || south !== plateId) {
                rgb = [255, 100, 255]; // Distinct pink for plate boundaries
            }
        }

        return rgb;
    },

    updateCache: function () {
        if (!MapGenerator.mapData || !MapGenerator.lod1) return;
        const w = MapGenerator.width;
        const h = MapGenerator.height;
        this.lodBuffers.x1.width = w; this.lodBuffers.x1.height = h;
        this.lodBuffers.x2.width = w / 2; this.lodBuffers.x2.height = h / 2;
        this.lodBuffers.x4.width = w / 4; this.lodBuffers.x4.height = h / 4;
        this.renderToBuffer(this.lodBuffers.x1, MapGenerator.mapData, w, h, true, 1);
        this.renderToBuffer(this.lodBuffers.x2, MapGenerator.lod1, w / 2, h / 2, true, 2);
        this.renderToBuffer(this.lodBuffers.x4, MapGenerator.lod2, w / 4, h / 4, true, 4);
        this.needsCacheUpdate = false;
    },

    renderToBuffer: function (canvas, data, w, h, withOverlays, scale = 1) {
        const ctx = canvas.getContext('2d', { alpha: false });
        const imgData = ctx.createImageData(w, h);
        const pixels = imgData.data;
        const hasRivers = withOverlays && MapGenerator.riverData;

        for (let i = 0; i < data.length; i++) {
            const lx = i % w, ly = Math.floor(i / w);
            const fullIdx = (ly * scale) * MapGenerator.width + (lx * scale);
            let r, g, b;

            if (this.mapMode === 'eco') {
                const rgb = this._getEcoBaseColor(fullIdx, data[i]);
                r = rgb[0];
                g = rgb[1];
                b = rgb[2];
            } else {
                const rgb = this.BiomeColorsRGB[data[i]] || [5, 10, 16];
                r = rgb[0];
                g = rgb[1];
                b = rgb[2];
            }

            // Resource mode
            if (withOverlays && this.mapMode === 'resource') {
                const res = MapGenerator.resourceData[fullIdx];
                if (res > 0) {
                    const colorHex = this.ResourceColors[res];
                    if (colorHex) {
                        r = parseInt(colorHex.slice(1, 3), 16);
                        g = parseInt(colorHex.slice(3, 5), 16);
                        b = parseInt(colorHex.slice(5, 7), 16);
                    }
                }
            }

            // Military mode
            if (withOverlays && this.mapMode === 'military') {
                const nationId = Empires.territoryMap ? Empires.territoryMap[fullIdx] : 0;
                if (nationId > 0) {
                    const colorHex = Empires.nations[nationId - 1].color;
                    r = parseInt(colorHex.slice(1, 3), 16);
                    g = parseInt(colorHex.slice(3, 5), 16);
                    b = parseInt(colorHex.slice(5, 7), 16);
                }
            }

            // Relief shading in ecological mode (if elevation layer is ON)
            if (this.mapMode === 'eco' && this.ecoLayers.elevation && MapGenerator.elevData) {
                const e = MapGenerator.elevData[fullIdx];
                const x = fullIdx % MapGenerator.width;
                const nextX = (x + 1) % MapGenerator.width;
                const nextE = MapGenerator.elevData[Math.floor(fullIdx / MapGenerator.width) * MapGenerator.width + nextX];
                const slope = (nextE - e) * 40;
                const shade = 1 + slope;

                r = Math.min(255, Math.max(0, Math.round(r * shade)));
                g = Math.min(255, Math.max(0, Math.round(g * shade)));
                b = Math.min(255, Math.max(0, Math.round(b * shade)));
            }

            // River overlay (integrated)
            const showRivers = (this.mapMode === 'political' || this.mapMode === 'eco' || this.mapMode === 'resource');
            if (hasRivers && showRivers && data[i] >= 3) {
                const flow = MapGenerator.riverData[fullIdx];
                if (flow > 0.60) {
                    const t = Math.min(1, (flow - 0.60) / 0.35);
                    r = Math.round(r * (1 - t) + 40 * t);
                    g = Math.round(g * (1 - t) + 110 * t);
                    b = Math.round(b * (1 - t) + 200 * t);
                }
            }

            const idx = i * 4;
            pixels[idx] = r;
            pixels[idx + 1] = g;
            pixels[idx + 2] = b;
            pixels[idx + 3] = 255;
        }

        ctx.putImageData(imgData, 0, 0);
    },

    screenToWorld: function (sx, sy) {
        let x = (sx - this.canvas.width / 2) / this.camera.zoom + this.camera.x;
        const y = (sy - this.canvas.height / 2) / this.camera.zoom + this.camera.y;

        // Wrap X
        x = ((x % MapGenerator.width) + MapGenerator.width) % MapGenerator.width;

        return {
            x: x,
            y: Math.max(0, Math.min(MapGenerator.height - 1, y))
        };
    },

    clampCamera: function () {
        const w = MapGenerator.width;
        const h = MapGenerator.height;
        const visibleW = this.canvas.width / this.camera.zoom;
        const visibleH = this.canvas.height / this.camera.zoom;

        // Horizontal WRAPPING (X-axis)
        this.camera.x = ((this.camera.x % w) + w) % w;

        // Vertical CLAMPING (Y-axis - Poles)
        const minY = visibleH / 2;
        const maxY = h - visibleH / 2;

        if (maxY > minY) {
            this.camera.y = Math.max(minY, Math.min(maxY, this.camera.y));
        } else {
            this.camera.y = h / 2;
        }
    },

    updateCamera: function (dt) {
        this.clampCamera();
    },

    draw: function () {
        if (this.needsCacheUpdate) this.updateCache();
        // Camera update handled in main loop or here
        this.ctx.fillStyle = '#050a10';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.ctx.save();
        this.ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
        this.ctx.scale(this.camera.zoom, this.camera.zoom);
        this.ctx.translate(-this.camera.x, -this.camera.y);

        this.drawSingleInstanceWorld();
        this.drawEntities();

        this.ctx.restore();
    },

    drawSingleInstanceWorld: function () {
        const W = MapGenerator.width;
        const H = MapGenerator.height;
        let buffer = this.lodBuffers.x1;
        if (this.camera.zoom < 0.25) buffer = this.lodBuffers.x4;
        else if (this.camera.zoom < 0.5) buffer = this.lodBuffers.x2;

        this.ctx.imageSmoothingEnabled = false;

        const visibleW = this.canvas.width / this.camera.zoom;
        const visibleH = this.canvas.height / this.camera.zoom;
        const startX = Math.floor((this.camera.x - visibleW / 2) / W) * W;
        const endX = Math.ceil((this.camera.x + visibleW / 2) / W) * W;

        for (let x = startX; x <= endX; x += W) {
            this.ctx.drawImage(buffer, 0, 0, buffer.width, buffer.height, x, 0, W, H);
        }

        const sL = this.camera.x - visibleW / 2;
        const sT = this.camera.y - visibleH / 2;
        if (this.camera.zoom > 0.6 && this.mapMode !== 'eco') this.drawBorders(sL, sT, visibleW, visibleH);
    },

    drawBorders: function (sL, sT, vW, vH) {
        const W = MapGenerator.width;
        const H = MapGenerator.height;
        const startX = Math.floor(sL);
        const startY = Math.max(0, Math.floor(sT));
        const endX = Math.ceil(sL + vW);
        const endY = Math.min(H - 1, Math.ceil(sT + vH));

        this.ctx.lineWidth = 0.5 / this.camera.zoom;
        for (let y = startY; y < endY; y++) {
            for (let x = startX; x < endX; x++) {
                // Wrap X for lookup
                const modX = ((x % W) + W) % W;
                const nextX = (((x + 1) % W) + W) % W;

                const idx = y * W + modX;
                const nid = Empires.territoryMap[idx];
                if (!nid) continue;

                const rNid = Empires.territoryMap[y * W + nextX];
                const dNid = (y < H - 1) ? Empires.territoryMap[(y + 1) * W + modX] : nid;

                if (rNid !== nid) {
                    this.ctx.strokeStyle = Empires.nations[nid - 1].color;
                    this.ctx.beginPath(); this.ctx.moveTo(x + 1, y); this.ctx.lineTo(x + 1, y + 1); this.ctx.stroke();
                }
                if (dNid !== nid) {
                    this.ctx.strokeStyle = Empires.nations[nid - 1].color;
                    this.ctx.beginPath(); this.ctx.moveTo(x, y + 1); this.ctx.lineTo(x + 1, y + 1); this.ctx.stroke();
                }
            }
        }
    },

    drawEntities: function () {
        if (this.mapMode === 'eco') return;
        const W = MapGenerator.width;
        const visibleW = this.canvas.width / this.camera.zoom;
        const visibleH = this.canvas.height / this.camera.zoom;
        const sL = this.camera.x - visibleW / 2;
        const sR = this.camera.x + visibleW / 2;
        const sT = this.camera.y - visibleH / 2;
        const sB = this.camera.y + visibleH / 2;

        Empires.nations.forEach(n => {
            n.cities.forEach(c => {
                // Find visible wrapped position
                const dx = ((c.x - this.camera.x + W / 2) % W + W) % W - W / 2;
                const wx = this.camera.x + dx;

                if (wx < sL - 10 || wx > sR + 10 || c.y < sT - 10 || c.y > sB + 10) return;
                this.ctx.fillStyle = n.color; this.ctx.strokeStyle = "#fff";
                this.ctx.lineWidth = 2 / this.camera.zoom;
                const s = Math.max(3, 10 / this.camera.zoom);
                this.ctx.fillRect(wx - s / 2, c.y - s / 2, s, s);
                this.ctx.strokeRect(wx - s / 2, c.y - s / 2, s, s);
            });
            n.units.forEach(u => {
                const dx = ((u.x - this.camera.x + W / 2) % W + W) % W - W / 2;
                const wx = this.camera.x + dx;

                if (wx < sL - 5 || wx > sR + 5 || u.y < sT - 5 || u.y > sB + 5) return;
                this.ctx.fillStyle = "#fff"; this.ctx.beginPath();
                this.ctx.arc(wx, u.y, Math.max(1, 3 / this.camera.zoom), 0, Math.PI * 2); this.ctx.fill();
            });
        });
    }
};
