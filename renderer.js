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

    screenToWorld: function (sx, sy) {
        const x = (sx - this.canvas.width / 2) / this.camera.zoom + this.camera.x;
        const y = (sy - this.canvas.height / 2) / this.camera.zoom + this.camera.y;
        return { x: (x + MapGenerator.width) % MapGenerator.width, y: (y + MapGenerator.height) % MapGenerator.height };
    },

    draw: function () {
        this.ctx.fillStyle = '#050a10';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.ctx.save();
        this.ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
        this.ctx.scale(this.camera.zoom, this.camera.zoom);
        this.ctx.translate(-this.camera.x, -this.camera.y);

        this.drawMap();
        this.drawBorders();
        this.drawEntities();

        this.ctx.restore();
    },

    drawMap: function () {
        const tileSize = 1;
        const visibleTilesX = Math.ceil(this.canvas.width / this.camera.zoom) + 2;
        const visibleTilesY = Math.ceil(this.canvas.height / this.camera.zoom) + 2;

        const startX = Math.floor(this.camera.x - visibleTilesX / 2);
        const startY = Math.floor(this.camera.y - visibleTilesY / 2);

        for (let y = startY; y < startY + visibleTilesY; y++) {
            for (let x = startX; x < startX + visibleTilesX; x++) {
                const wx = (x + MapGenerator.width) % MapGenerator.width;
                const wy = (y + MapGenerator.height) % MapGenerator.height;
                const idx = wy * MapGenerator.width + wx;

                let color = this.BiomeColors[MapGenerator.mapData[idx]];

                if (this.mapMode === 'resource') {
                    const res = MapGenerator.resourceData[idx];
                    if (res > 0) color = this.ResourceColors[res];
                } else if (this.mapMode === 'military') {
                    const nationId = Empires.territoryMap[idx];
                    if (nationId > 0) color = Empires.nations[nationId - 1].color;
                }

                this.ctx.fillStyle = color;
                this.ctx.fillRect(x, y, 1, 1);
            }
        }
    },

    drawBorders: function () {
        if (this.camera.zoom < 0.5) return; // Hide borders when zoomed far out

        const visibleTilesX = Math.ceil(this.canvas.width / this.camera.zoom) + 2;
        const visibleTilesY = Math.ceil(this.canvas.height / this.camera.zoom) + 2;
        const startX = Math.floor(this.camera.x - visibleTilesX / 2);
        const startY = Math.floor(this.camera.y - visibleTilesY / 2);

        this.ctx.lineWidth = 0.5 / this.camera.zoom;

        for (let y = startY; y < startY + visibleTilesY; y++) {
            for (let x = startX; x < startX + visibleTilesX; x++) {
                const wx = (x + MapGenerator.width) % MapGenerator.width;
                const wy = (y + MapGenerator.height) % MapGenerator.height;
                const idx = wy * MapGenerator.width + wx;

                const nationId = Empires.territoryMap[idx];
                if (nationId === 0) continue;

                // Check neighbors for border
                const right = wy * MapGenerator.width + ((wx + 1) % MapGenerator.width);
                const down = ((wy + 1) % MapGenerator.height) * MapGenerator.width + wx;

                if (Empires.territoryMap[right] !== nationId) {
                    this.ctx.strokeStyle = Empires.nations[nationId - 1].color;
                    this.ctx.beginPath();
                    this.ctx.moveTo(x + 1, y);
                    this.ctx.lineTo(x + 1, y + 1);
                    this.ctx.stroke();
                }
                if (Empires.territoryMap[down] !== nationId) {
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
            // Cities
            nation.cities.forEach(city => {
                this.ctx.fillStyle = nation.color;
                this.ctx.strokeStyle = "#fff";
                this.ctx.lineWidth = 2 / this.camera.zoom;

                const size = 6 / this.camera.zoom;
                this.ctx.fillRect(city.x - size / 2, city.y - size / 2, size, size);
                this.ctx.strokeRect(city.x - size / 2, city.y - size / 2, size, size);
            });

            // Districts
            nation.districts.forEach(d => {
                this.ctx.fillStyle = nation.color;
                this.ctx.globalAlpha = 0.6;
                const size = 3 / this.camera.zoom;
                this.ctx.fillRect(d.x - size / 2, d.y - size / 2, size, size);
                this.ctx.globalAlpha = 1.0;
            });

            // Units
            nation.units.forEach(unit => {
                this.ctx.fillStyle = "#fff";
                this.ctx.beginPath();
                this.ctx.arc(unit.x, unit.y, 2 / this.camera.zoom, 0, Math.PI * 2);
                this.ctx.fill();
            });
        });
    }
};
