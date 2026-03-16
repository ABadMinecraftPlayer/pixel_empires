/**
 * Empires System
 * Handles Nations, Cities, Units, Districts, and Zoning behaviors.
 */

const Empires = {
    nations: [],
    selectedNation: null,
    territoryMap: null, // Uint16Array mapping tile index to Nation index (0 = none)
    turn: 1,

    init: function () {
        console.log("Empires System Initializing...");
        this.nations = [];
        this.territoryMap = new Uint16Array(MapGenerator.width * MapGenerator.height);
        this.territoryMap.fill(0); // 0 means unmapped/neutral

        this.spawnInitialNations(5);
    },

    spawnInitialNations: function (count) {
        const names = ["Aethelgard", "Brithonia", "Caldaria", "Durnovar", "Eostia"];
        const colors = ["#00f2ff", "#D81B60", "#8E24AA", "#1E88E5", "#00897B"];

        for (let i = 0; i < count; i++) {
            const nation = new Nation(names[i], colors[i], i + 1);
            let x, y, idx;
            let attempts = 0;
            do {
                x = Math.floor(Math.random() * MapGenerator.width);
                y = Math.floor(Math.random() * MapGenerator.height);
                idx = y * MapGenerator.width + x;
                attempts++;
            } while (MapGenerator.mapData[idx] === MapGenerator.Biomes.OCEAN && attempts < 2000);

            const capital = new City("Capital", x, y, nation, true);
            nation.addCity(capital);
            this.nations.push(nation);

            // Initial territory claim around capital
            this.claimTerritory(nation, x, y, 10);
        }
    },

    claimTerritory: function (nation, centerX, centerY, radius) {
        // Cache for noise sampling
        const seed = radius * 31 + nation.id * 17;

        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const rx = centerX + dx;
                const ry = centerY + dy;

                // Bounds check
                if (rx < 0 || rx >= MapGenerator.width || ry < 0 || ry >= MapGenerator.height) continue;
                const idx = ry * MapGenerator.width + rx;

                // Simple radius check first
                const distSq = dx * dx + dy * dy;
                if (distSq > radius * radius) continue;

                // ── Organic Warp + Terrain Resistance ─────────
                // Use noise to perturb the expansion edge
                Noise.seed = seed;
                const warp = Noise.get2D(rx, ry, radius > 15 ? 10 : 5, 2, MapGenerator.width, MapGenerator.height) * 0.4;

                // Terrain resistance: hard to cross mountains or water
                const elev = MapGenerator.elevData[idx];
                const res = MapGenerator.mapData[idx] === MapGenerator.Biomes.OCEAN ? 3.0 : (elev > 0.75 ? 2.5 : 1.0);

                // Effective distance
                if (Math.sqrt(distSq) * res + warp * radius < radius) {
                    // Claim if neutral
                    if (this.territoryMap[idx] === 0) {
                        this.territoryMap[idx] = nation.id;
                    }
                }
            }
        }
    },

    update: function (dt) {
        this.nations.forEach(n => n.update(dt));
    }
};

class Nation {
    constructor(name, color, id) {
        this.id = id;
        this.name = name;
        this.color = color;
        this.leader = { name: "Commander " + name, traits: ["Grand Strategist"] };
        this.resources = { food: 500, iron: 100, timber: 200, gold: 1000, oil: 0, rare: 0 };
        this.cities = [];
        this.units = [];
        this.districts = []; // Formerly Improvements
        this.relationships = {};
        this.stability = 100;
        this.ideology = "Imperial";
    }

    addCity(city) {
        this.cities.push(city);
    }

    addDistrict(type, x, y) {
        const dist = new District(type, x, y, this);
        this.districts.push(dist);
        return dist;
    }

    update(dt) {
        this.cities.forEach(c => c.update(dt));
        this.units.forEach(u => u.update(dt));
        this.districts.forEach(d => d.update(dt));

        // Income calculation based on Zoning and Districts
        this.cities.forEach(c => {
            // Residential: Population growth
            // Commercial: Gold income
            // Industrial: Production/Resources
            this.resources.gold += (c.population * c.zoning.c * 0.0001) * (dt / 1000);
            this.resources.food += (c.population * c.zoning.r * 0.00005) * (dt / 1000);
        });

        this.districts.forEach(dist => {
            const idx = dist.y * MapGenerator.width + dist.x;
            const res = MapGenerator.resourceData[idx];
            if (res > 0) {
                const keys = ["none", "food", "iron", "timber", "gold", "oil", "rare", "coal"];
                this.resources[keys[res]] += 10 * (dt / 1000); // Booster resource extraction
            }
        });
    }

    spawnUnit(type, x, y) {
        if (this.resources.gold >= 100) {
            this.resources.gold -= 100;
            const unit = new Unit(type, x, y, this);
            this.units.push(unit);
            return unit;
        }
        return null;
    }
}

class City {
    constructor(name, x, y, nation, isCapital = false) {
        this.name = name;
        this.x = x;
        this.y = y;
        this.nation = nation;
        this.isCapital = isCapital;
        this.population = 5000;
        this.zoning = { r: 0.33, c: 0.33, i: 0.34 }; // Residential, Commercial, Industrial
        this.growthRate = 1.05;
        this.expansionTimer = 0;
        this.territoryRadius = 10;
    }

    update(dt) {
        // Growth modified by Residential zoning
        const actualGrowth = 1 + (this.growthRate - 1) * this.zoning.r * (dt / 10000);
        this.population *= actualGrowth;

        // Territory Expansion logic
        this.expansionTimer += dt;
        if (this.expansionTimer > 10000) { // Expand every 10s
            this.expansionTimer = 0;
            this.territoryRadius += 0.5;
            Empires.claimTerritory(this.nation, this.x, this.y, Math.floor(this.territoryRadius));
        }
    }
}

class District {
    constructor(type, x, y, nation) {
        this.type = type;
        this.x = x;
        this.y = y;
        this.nation = nation;
    }
    update(dt) { }
}

class Unit {
    constructor(type, x, y, nation) {
        this.type = type;
        this.x = x;
        this.y = y;
        this.targetX = x;
        this.targetY = y;
        this.nation = nation;
        this.speed = 0.02; // Faster movement for high-res map
    }

    update(dt) {
        if (this.x !== this.targetX || this.y !== this.targetY) {
            this.moveToTarget(dt);
        }
    }

    moveToTarget(dt) {
        const dx = this.targetX - this.x;
        const dy = this.targetY - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < 1) {
            this.x = this.targetX;
            this.y = this.targetY;
        } else {
            const moveDist = this.speed * dt;
            this.x += (dx / dist) * moveDist;
            this.y += (dy / dist) * moveDist;

            this.x = (this.x + MapGenerator.width) % MapGenerator.width;
            this.y = (this.y + MapGenerator.height) % MapGenerator.height;
        }
    }

    setTarget(tx, ty) {
        this.targetX = tx;
        this.targetY = ty;
    }
}
