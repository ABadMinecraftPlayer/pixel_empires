const Renderer = {
    canvas: null,
    ctx: null,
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
        this.handleResize();
        window.addEventListener('resize', () => this.handleResize());
    },

    handleResize: function () {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    },

    setMapMode: function (mode) {
        this.mapMode = mode;
    },

    screenToWorld: function (sx, sy) {
        const x = (sx - this.canvas.width / 2) / this.camera.zoom + this.camera.x;
        const y = (sy - this.canvas.height / 2) / this.camera.zoom + this.camera.y;
        return { x: (x + MapGenerator.width) % MapGenerator.width, y: (y + MapGenerator.height) % MapGenerator.height };
    },

    draw: function () {
        // Clear background
        this.ctx.fillStyle = '#0a0c10';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.ctx.save();
        this.ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
        this.ctx.scale(this.camera.zoom, this.camera.zoom);
        this.ctx.translate(-this.camera.x, -this.camera.y);

        this.drawAdaptiveMap();
        this.drawEntities();

        this.ctx.restore();
    },

    drawAdaptiveMap: function () {
        let step = 1;
        let data = MapGenerator.mapData;
        let w = MapGenerator.width;
        let h = MapGenerator.height;

        // Adaptive Selection (LOD)
        if (this.camera.zoom < 0.25 && MapGenerator.lod2) {
            step = 4;
            data = MapGenerator.lod2;
            w = Math.floor(MapGenerator.width / 4);
            h = Math.floor(MapGenerator.height / 4);
        } else if (this.camera.zoom < 0.5 && MapGenerator.lod1) {
            step = 2;
            data = MapGenerator.lod1;
            w = Math.floor(MapGenerator.width / 2);
            h = Math.floor(MapGenerator.height / 2);
        }

        const visibleW = this.canvas.width / this.camera.zoom;
        const visibleH = this.canvas.height / this.camera.zoom;
        const startX = Math.floor((this.camera.x / step) - (visibleW / 2) / step);
        const startY = Math.floor((this.camera.y / step) - (visibleH / 2) / step);
        const numX = Math.ceil(visibleW / step) + 2;
        const numY = Math.ceil(visibleH / step) + 2;

        for (let y = startY; y < startY + numY; y++) {
            for (let x = startX; x < startX + numX; x++) {
                const wx = ((x % w) + w) % w;
                const wy = ((y % h) + h) % h;
                const idx = wy * w + wx;

                let color = this.BiomeColors[data[idx]];

                // Overlays only on full resolution for clarity
                if (step === 1) {
                    if (this.mapMode === 'resource') {
                        const res = MapGenerator.resourceData[idx];
                        if (res > 0) color = this.ResourceColors[res];
                    } else if (this.mapMode === 'military') {
                        const nationId = Empires.territoryMap[idx];
                        if (nationId > 0) color = Empires.nations[nationId - 1].color;
                    }
                }

                this.ctx.fillStyle = color;
                this.ctx.fillRect(x * step, y * step, step, step);
            }
        }

        // Draw borders only when zoomed in
        if (this.camera.zoom > 0.6) {
            const worldStartX = Math.floor(this.camera.x - visibleW / 2);
            const worldStartY = Math.floor(this.camera.y - visibleH / 2);
            this.drawBorders(worldStartX, worldStartY, worldStartX + visibleW + 2, worldStartY + visibleH + 2);
        }
    },

    drawBorders: function (sX, sY, eX, eY) {
        this.ctx.lineWidth = 0.5 / this.camera.zoom;
        for (let y = sY; y < eY; y++) {
            for (let x = sX; x < eX; x++) {
                const wx = ((x % MapGenerator.width) + MapGenerator.width) % MapGenerator.width;
                const wy = ((y % MapGenerator.height) + MapGenerator.height) % MapGenerator.height;
                const idx = wy * MapGenerator.width + wx;
                const nationId = Empires.territoryMap[idx];
                if (nationId === 0) continue;

                const r = wy * MapGenerator.width + ((wx + 1) % MapGenerator.width);
                const d = ((wy + 1) % MapGenerator.height) * MapGenerator.width + wx;

                this.ctx.strokeStyle = Empires.nations[nationId - 1].color;
                if (Empires.territoryMap[r] !== nationId) {
                    this.ctx.beginPath();
                    this.ctx.moveTo(x + 1, y);
                    this.ctx.lineTo(x + 1, y + 1);
                    this.ctx.stroke();
                }
                if (Empires.territoryMap[d] !== nationId) {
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

            // Units
            nation.units.forEach(unit => {
                this.ctx.fillStyle = "#fff";
                this.ctx.beginPath();
                this.ctx.arc(unit.x, unit.y, Math.max(1, 2 / this.camera.zoom), 0, Math.PI * 2);
                this.ctx.fill();
            });
        });
    }
};
