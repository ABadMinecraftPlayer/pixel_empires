const Renderer = {
    canvas: null,
    ctx: null,
    // Triple-buffered LOD canvases
    lodCanvases: {
        x1: null, // Full res
        x2: null, // 1/2 res
        x4: null  // 1/4 res
    },
    needsCacheUpdate: true,
    mapMode: 'political',
    camera: {
        x: 500,
        y: 500,
        zoom: 1.0,
        minZoom: 0.05, // Allow zooming out further for grand strategy
        maxZoom: 15.0
    },

    BiomeColors: {
        0: '#004466', // OCEAN (Deep)
        1: '#c2b280', // MEDITERRANEAN
        2: '#2e7d32', // TROPICAL_RAINFOREST
        3: '#827717', // TROPICAL_SAVANNA
        4: '#fbc02d', // DESERT
        5: '#7cb342', // TEMPERATE_GRASSLAND
        6: '#388e3c', // TEMPERATE_DECIDUOUS_FOREST
        7: '#1b5e20', // TEMPERATE_CONIFEROUS_FOREST
        8: '#4db6ac', // TAIGA
        9: '#b0bec5', // TUNDRA
        10: '#ffffff' // ALPINE (Snow)
    },

    ResourceColors: {
        1: '#81c784', // Food (Green)
        2: '#90a4ae', // Iron (Grey)
        3: '#795548', // Timber (Brown)
        4: '#ffd740', // Gold (Yellow)
        5: '#212121', // Oil (Black)
        6: '#b3e5fc'  // Rare (Cyan)
    },

    init: function () {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d', { alpha: false });

        // Initialize offscreen buffers
        this.lodCanvases.x1 = document.createElement('canvas');
        this.lodCanvases.x2 = document.createElement('canvas');
        this.lodCanvases.x4 = document.createElement('canvas');

        this.handleResize();
        window.addEventListener('resize', () => this.handleResize());
    },

    handleResize: function () {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    },

    setMapMode: function (mode) {
        this.mapMode = mode;
        this.needsCacheUpdate = true;
    },

    updateCache: function () {
        if (!MapGenerator.mapData) return;

        console.log("Updating Renderer LOD Canvases...");

        // Update x1 (Full)
        this.renderToBuffer(this.lodCanvases.x1, MapGenerator.mapData, MapGenerator.width, MapGenerator.height);
        // Update x2 (1/2 Res)
        this.renderToBuffer(this.lodCanvases.x2, MapGenerator.lod1, MapGenerator.width / 2, MapGenerator.height / 2);
        // Update x4 (1/4 Res)
        this.renderToBuffer(this.lodCanvases.x4, MapGenerator.lod2, MapGenerator.width / 4, MapGenerator.height / 4);

        this.needsCacheUpdate = false;
        console.log("Renderer Triple-Buffer Cache Ready.");
    },

    renderToBuffer: function (canvas, data, w, h) {
        if (!data) return;

        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { alpha: false });
        const imgData = ctx.createImageData(w, h);
        const pixels = imgData.data;

        for (let i = 0; i < data.length; i++) {
            let colorHex = this.BiomeColors[data[i]];

            // Resource Overlay only on LOD1 (x1) for performance and clarity
            if (canvas === this.lodCanvases.x1) {
                if (this.mapMode === 'resource') {
                    const res = MapGenerator.resourceData[i];
                    if (res > 0) colorHex = this.ResourceColors[res];
                } else if (this.mapMode === 'military') {
                    const nationId = Empires.territoryMap[i];
                    if (nationId > 0) colorHex = Empires.nations[nationId - 1].color;
                }
            }

            const r = parseInt(colorHex.slice(1, 3), 16);
            const g = parseInt(colorHex.slice(3, 5), 16);
            const b = parseInt(colorHex.slice(5, 7), 16);

            const idx = i * 4;
            pixels[idx] = r;
            pixels[idx + 1] = g;
            pixels[idx + 2] = b;
            pixels[idx + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
    },

    screenToWorld: function (sx, sy) {
        const x = (sx - this.canvas.width / 2) / this.camera.zoom + this.camera.x;
        const y = (sy - this.canvas.height / 2) / this.camera.zoom + this.camera.y;
        return { x: (x + MapGenerator.width) % MapGenerator.width, y: (y + MapGenerator.height) % MapGenerator.height };
    },

    draw: function () {
        if (this.needsCacheUpdate) this.updateCache();

        // Background
        this.ctx.fillStyle = '#050a10';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.ctx.save();
        this.ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
        this.ctx.scale(this.camera.zoom, this.camera.zoom);
        this.ctx.translate(-this.camera.x, -this.camera.y);

        this.drawTiledMap();
        this.drawEntities();

        this.ctx.restore();
    },

    drawTiledMap: function () {
        // Choose best LOD canvas based on zoom
        let activeBuffer = this.lodCanvases.x1;
        let scale = 1;

        if (this.camera.zoom < 0.25) {
            activeBuffer = this.lodCanvases.x4;
            scale = 4;
        } else if (this.camera.zoom < 0.5) {
            activeBuffer = this.lodCanvases.x2;
            scale = 2;
        }

        // Draw 3x3 grid for seamless wrapping
        const w = MapGenerator.width;
        const h = MapGenerator.height;

        // Use drawImage which is heavily hardware accelerated
        // Since we are translated to world coords, we just draw at multiple origins
        for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
                this.ctx.drawImage(activeBuffer, ox * w, oy * h, w, h);
            }
        }

        // Draw borders only when zoomed in (direct to main canvas)
        if (this.camera.zoom > 0.6) {
            this.drawBorders();
        }
    },

    drawBorders: function () {
        // Sub-rect rendering for borders to save iterations
        const visibleW = this.canvas.width / this.camera.zoom;
        const visibleH = this.canvas.height / this.camera.zoom;
        const startX = Math.floor(this.camera.x - visibleW / 2);
        const startY = Math.floor(this.camera.y - visibleH / 2);
        const endX = startX + visibleW + 2;
        const endY = startY + visibleH + 2;

        this.ctx.lineWidth = 0.5 / this.camera.zoom;
        for (let y = startY; y < endY; y++) {
            for (let x = startX; x < endX; x++) {
                const wx = ((x % MapGenerator.width) + MapGenerator.width) % MapGenerator.width;
                const wy = ((y % MapGenerator.height) + MapGenerator.height) % MapGenerator.height;
                const idx = wy * MapGenerator.width + wx;
                const nationId = Empires.territoryMap[idx];
                if (nationId === 0) continue;

                const r = wy * MapGenerator.width + ((wx + 1) % MapGenerator.width);
                const d = ((wy + 1) % MapGenerator.height) * MapGenerator.width + wx;

                if (Empires.territoryMap[r] !== nationId) {
                    this.ctx.strokeStyle = Empires.nations[nationId - 1].color;
                    this.ctx.beginPath();
                    this.ctx.moveTo(x + 1, y);
                    this.ctx.lineTo(x + 1, y + 1);
                    this.ctx.stroke();
                }
                if (Empires.territoryMap[d] !== nationId) {
                    this.ctx.strokeStyle = Empires.nations[nationId - 1].color;
                    this.ctx.beginPath();
                    this.ctx.moveTo(x, y + 1);
                    this.ctx.lineTo(x + 1, y + 1);
                    this.ctx.stroke();
                }
            }
        }
    },

    drawEntities: function () {
        Empires.nations.forEach(nation => {
            nation.cities.forEach(city => {
                this.ctx.fillStyle = nation.color;
                this.ctx.strokeStyle = "#fff";
                this.ctx.lineWidth = 2 / this.camera.zoom;
                const size = Math.max(2, 6 / this.camera.zoom);
                this.ctx.fillRect(city.x - size / 2, city.y - size / 2, size, size);
                this.ctx.strokeRect(city.x - size / 2, city.y - size / 2, size, size);
            });
            nation.units.forEach(unit => {
                this.ctx.fillStyle = "#fff";
                this.ctx.beginPath();
                this.ctx.arc(unit.x, unit.y, Math.max(1, 2 / this.camera.zoom), 0, Math.PI * 2);
                this.ctx.fill();
            });
        });
    }
};
