const Renderer = {
    canvas: null,
    ctx: null,
    offscreenCanvas: null,
    offscreenCtx: null,
    needsCacheUpdate: true,
    mapMode: 'political',
    camera: {
        x: 500,
        y: 500,
        zoom: 1.0,
        minZoom: 0.1,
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

        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d', { alpha: false });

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

        this.offscreenCanvas.width = MapGenerator.width;
        this.offscreenCanvas.height = MapGenerator.height;

        const imgData = this.offscreenCtx.createImageData(MapGenerator.width, MapGenerator.height);
        const data = imgData.data;

        for (let i = 0; i < MapGenerator.mapData.length; i++) {
            let colorHex = this.BiomeColors[MapGenerator.mapData[i]];

            if (this.mapMode === 'resource') {
                const res = MapGenerator.resourceData[i];
                if (res > 0) colorHex = this.ResourceColors[res];
            } else if (this.mapMode === 'military') {
                const nationId = Empires.territoryMap[i];
                if (nationId > 0) colorHex = Empires.nations[nationId - 1].color;
            }

            const r = parseInt(colorHex.slice(1, 3), 16);
            const g = parseInt(colorHex.slice(3, 5), 16);
            const b = parseInt(colorHex.slice(5, 7), 16);

            const idx = i * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
        }

        this.offscreenCtx.putImageData(imgData, 0, 0);

        // Draw borders onto the cache to save per-frame logic
        this.drawBordersToCache();

        this.needsCacheUpdate = false;
        console.log("Renderer Cache Updated (" + this.mapMode + ")");
    },

    drawBordersToCache: function () {
        this.offscreenCtx.lineWidth = 1;
        for (let y = 0; y < MapGenerator.height; y++) {
            for (let x = 0; x < MapGenerator.width; x++) {
                const idx = y * MapGenerator.width + x;
                const nationId = Empires.territoryMap[idx];
                if (nationId === 0) continue;

                const right = y * MapGenerator.width + ((x + 1) % MapGenerator.width);
                const down = ((y + 1) % MapGenerator.height) * MapGenerator.width + x;

                this.offscreenCtx.strokeStyle = Empires.nations[nationId - 1].color;
                if (Empires.territoryMap[right] !== nationId) {
                    this.offscreenCtx.beginPath();
                    this.offscreenCtx.moveTo(x + 1, y);
                    this.offscreenCtx.lineTo(x + 1, y + 1);
                    this.offscreenCtx.stroke();
                }
                if (Empires.territoryMap[down] !== nationId) {
                    this.offscreenCtx.beginPath();
                    this.offscreenCtx.moveTo(x, y + 1);
                    this.offscreenCtx.lineTo(x + 1, y + 1);
                    this.offscreenCtx.stroke();
                }
            }
        }
    },

    screenToWorld: function (sx, sy) {
        const x = (sx - this.canvas.width / 2) / this.camera.zoom + this.camera.x;
        const y = (sy - this.canvas.height / 2) / this.camera.zoom + this.camera.y;
        return { x: (x + MapGenerator.width) % MapGenerator.width, y: (y + MapGenerator.height) % MapGenerator.height };
    },

    draw: function () {
        if (this.needsCacheUpdate) this.updateCache();

        // Clear
        this.ctx.fillStyle = '#050a10';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.ctx.save();
        this.ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
        this.ctx.scale(this.camera.zoom, this.camera.zoom);
        this.ctx.translate(-this.camera.x, -this.camera.y);

        // Draw cached map (Handles wrapping by drawing multiple times if needed)
        // For simplicity, we draw the main one and its 8 neighbors for seamless panning
        for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
                this.ctx.drawImage(this.offscreenCanvas, ox * MapGenerator.width, oy * MapGenerator.height);
            }
        }

        this.drawEntities();

        this.ctx.restore();
    },

    drawEntities: function () {
        Empires.nations.forEach(nation => {
            // Cities (Locked to Pixel Grid)
            nation.cities.forEach(city => {
                this.ctx.fillStyle = nation.color;
                this.ctx.strokeStyle = "#fff";
                this.ctx.lineWidth = Math.min(2, 2 / this.camera.zoom);

                // Draw as a 5x5 block of pixels, aligned to grid
                const size = 5;
                const offset = Math.floor(size / 2);
                this.ctx.fillRect(city.x - offset, city.y - offset, size, size);
                this.ctx.strokeRect(city.x - offset, city.y - offset, size, size);
            });

            // Districts
            nation.districts.forEach(d => {
                this.ctx.fillStyle = nation.color;
                this.ctx.globalAlpha = 0.6;
                const size = 3;
                const offset = Math.floor(size / 2);
                this.ctx.fillRect(d.x - offset, d.y - offset, size, size);
                this.ctx.globalAlpha = 1.0;
            });

            // Units
            nation.units.forEach(unit => {
                this.ctx.fillStyle = "#fff";
                this.ctx.beginPath();
                // Radius also scaled but slightly larger for visibility
                this.ctx.arc(unit.x, unit.y, 2, 0, Math.PI * 2);
                this.ctx.fill();
            });
        });
    }
};
