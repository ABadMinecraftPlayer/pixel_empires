document.addEventListener('DOMContentLoaded', () => {
    const titleScreen = document.getElementById('title-screen');
    const inGameUI = document.getElementById('in-game-ui');
    const mainMenu = document.getElementById('main-menu');
    const settingsMenu = document.getElementById('settings-menu');

    const btnNewGameMenu = document.getElementById('btn-new-game-menu');
    const btnContinue = document.getElementById('btn-continue');
    const btnSettings = document.getElementById('btn-settings');
    const btnNewGame = document.getElementById('btn-new-game');
    const btnBackSettings = document.getElementById('btn-back-settings');
    const btnMenu = document.getElementById('btn-menu');

    const continentalUpliftInput = document.getElementById('continental-uplift');
    const seaLevelInput = document.getElementById('sea-level');
    const upliftVal = document.getElementById('uplift-val');
    const seaLevelVal = document.getElementById('sea-level-val');

    const noiseScaleInput = null; // Replaced
    const globalTempInput = document.getElementById('global-temp');
    const scaleVal = null; // Replaced
    const tempVal = document.getElementById('temp-val');
    const continentCountInput = document.getElementById('continent-count');
    const worldSeedInput = document.getElementById('world-seed');
    const btnRandomSeed = document.getElementById('btn-random-seed');

    const ecoPanel = document.getElementById('eco-panel');
    const ecoBiomes = document.getElementById('eco-biomes');
    const ecoElevation = document.getElementById('eco-elevation');
    const ecoPrecip = document.getElementById('eco-precip');
    const ecoTemp = document.getElementById('eco-temp');
    const ecoPlates = document.getElementById('eco-plates');

    let isPlaying = false;
    let gameSpeed = 1;
    let gameTime = {
        days: 1,
        month: 0,
        year: 1000,
        timer: 0
    };

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    // --- GUI Event Listeners ---

    function updateSeedFromUI() {
        const base = (worldSeedInput.value || "WORLD").split('#')[0];
        const plates = continentCountInput.value;
        const temp = globalTempInput.value;
        const uplift = continentalUpliftInput.value;
        const sea = seaLevelInput.value;
        worldSeedInput.value = `${base}#${plates}-${temp}-${uplift}-${sea}`;
    }

    continentalUpliftInput?.addEventListener('input', (e) => {
        upliftVal.textContent = e.target.value + "%";
        updateSeedFromUI();
    });
    seaLevelInput?.addEventListener('input', (e) => {
        seaLevelVal.textContent = e.target.value + "%";
        updateSeedFromUI();
    });
    globalTempInput?.addEventListener('input', (e) => {
        const v = parseInt(e.target.value);
        const celsius = Math.round(-20 + (v / 100) * 70);
        tempVal.textContent = celsius + "°C";
        updateSeedFromUI();
    });
    continentCountInput?.addEventListener('input', () => updateSeedFromUI());

    worldSeedInput?.addEventListener('input', (e) => {
        // SMART PARSER: Sync all inputs if seed suffix changes (#Plates-Temp-Uplift-Sea)
        const parts = e.target.value.split('#');
        if (parts.length > 1) {
            const params = parts[1].split('-');
            if (params.length >= 1) continentCountInput.value = params[0];
            if (params.length >= 2) {
                globalTempInput.value = params[1];
                const v = parseInt(params[1]);
                const celsius = Math.round(-20 + (v / 100) * 70);
                tempVal.textContent = celsius + "°C";
            }
            if (params.length >= 3) {
                continentalUpliftInput.value = params[2];
                upliftVal.textContent = params[2] + "%";
            }
            if (params.length >= 4) {
                seaLevelInput.value = params[3];
                seaLevelVal.textContent = params[3] + "%";
            }
        }
    });

    btnRandomSeed?.addEventListener('click', () => {
        const base = Math.random().toString(36).substring(2, 10).toUpperCase();
        const plates = continentCountInput.value;
        const temp = globalTempInput.value;
        const uplift = continentalUpliftInput.value;
        const sea = seaLevelInput.value;
        worldSeedInput.value = `${base}#${plates}-${temp}-${uplift}-${sea}`;
    });

    // Initialize seed
    if (worldSeedInput && !worldSeedInput.value) {
        btnRandomSeed.click();
    }

    const zoneR = document.getElementById('zone-r');
    const zoneC = document.getElementById('zone-c');
    const zoneI = document.getElementById('zone-i');
    const rVal = document.getElementById('r-val');
    const cVal = document.getElementById('c-val');
    const iVal = document.getElementById('i-val');

    let buildMode = false;

    // Zoning Sliders
    [zoneR, zoneC, zoneI].forEach(s => {
        s?.addEventListener('input', () => {
            if (Empires.selectedNation && Empires.selectedNation.cities[0]) {
                const city = Empires.selectedNation.cities[0];
                city.zoning.r = parseInt(zoneR.value) / 100;
                city.zoning.c = parseInt(zoneC.value) / 100;
                city.zoning.i = parseInt(zoneI.value) / 100;
                rVal.textContent = zoneR.value + "%";
                cVal.textContent = zoneC.value + "%";
                iVal.textContent = zoneI.value + "%";
            }
        });
    });

    const genModeSelect = document.getElementById('gen-mode');
    const continentLabel = document.getElementById('continent-label');
    const realisticWarning = document.getElementById('realistic-warning');

    genModeSelect?.addEventListener('change', (e) => {
        const mode = e.target.value;
        if (mode === 'realistic') {
            continentLabel.innerHTML = `Tectonic Plates: `;
            realisticWarning.classList.remove('hidden');
        } else {
            continentLabel.innerHTML = `Continents: `;
            realisticWarning.classList.add('hidden');
        }
    });

    btnNewGameMenu?.addEventListener('click', () => {
        mainMenu.classList.add('hidden');
        settingsMenu.classList.remove('hidden');
    });

    btnBackSettings?.addEventListener('click', () => {
        settingsMenu.classList.add('hidden');
        mainMenu.classList.remove('hidden');
    });

    btnNewGame?.addEventListener('click', startGame);

    btnMenu?.addEventListener('click', () => {
        isPlaying = false;
        titleScreen.classList.remove('hidden');
        mainMenu.classList.remove('hidden');
        settingsMenu.classList.add('hidden');
        inGameUI.classList.add('hidden');
    });

    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            const mode = btn.getAttribute('data-mode');
            if (typeof Renderer !== 'undefined') Renderer.setMapMode(mode);

            // Toggle ECO panel
            if (mode === 'eco') {
                ecoPanel.classList.remove('hidden');
            } else {
                ecoPanel.classList.add('hidden');
            }
        });
    });

    // Speed Controls
    document.querySelectorAll('.speed-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            gameSpeed = parseInt(btn.getAttribute('data-speed'));
        });
    });

    // Hook up ECO panel checkboxes
    [ecoBiomes, ecoElevation, ecoPrecip, ecoTemp, ecoPlates].forEach(cb => {
        cb?.addEventListener('change', (e) => {
            const id = e.target.id.replace('eco-', '');
            if (typeof Renderer !== 'undefined') {
                Renderer.setEcoLayer(id, e.target.checked);
            }
        });
    });

    const canvas = document.getElementById('game-canvas');
    const nationOverlay = document.getElementById('nation-overlay');
    const btnCloseOverlay = document.getElementById('btn-close-overlay');

    // Camera Panning & Zooming
    let isDragging = false;
    let lastMouseX = 0;
    let lastMouseY = 0;

    canvas?.addEventListener('mousedown', (e) => {
        if (e.button === 0) {
            isDragging = true;
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
        }
    });

    window.addEventListener('mousemove', (e) => {
        if (isDragging && typeof Renderer !== 'undefined') {
            const dx = (e.clientX - lastMouseX) / Renderer.camera.zoom;
            const dy = (e.clientY - lastMouseY) / Renderer.camera.zoom;
            Renderer.camera.x -= dx;
            Renderer.camera.y -= dy;
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
        }
    });

    window.addEventListener('mouseup', () => isDragging = false);

    canvas?.addEventListener('wheel', (e) => {
        if (typeof Renderer !== 'undefined') {
            e.preventDefault();
            const zoomSpeed = 0.1;
            const delta = e.deltaY > 0 ? -zoomSpeed : zoomSpeed;
            Renderer.camera.zoom = Math.min(Math.max(Renderer.camera.zoom + (delta * Renderer.camera.zoom), Renderer.camera.minZoom), Renderer.camera.maxZoom);
        }
    }, { passive: false });

    canvas?.addEventListener('click', (e) => {
        if (!isPlaying || isDragging) return;
        handleCanvasClick(e);
    });

    btnCloseOverlay?.addEventListener('click', () => {
        nationOverlay.classList.add('hidden');
        buildMode = false;
    });

    const btnRecruit = document.getElementById('btn-recruit');
    btnRecruit?.addEventListener('click', () => {
        if (Empires.selectedNation) {
            const city = Empires.selectedNation.cities[0];
            Empires.selectedNation.spawnUnit('infantry', city.x, city.y);
        }
    });

    const btnBuild = document.getElementById('btn-build');
    btnBuild?.addEventListener('click', () => {
        buildMode = true;
        nationOverlay.classList.add('hidden');
        alert("Select a resource tile to establish a District.");
    });

    function handleCanvasClick(e) {
        if (typeof Renderer === 'undefined' || typeof Empires === 'undefined') return;
        const rect = canvas.getBoundingClientRect();
        const worldCoords = Renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const gridX = Math.floor(worldCoords.x);
        const gridY = Math.floor(worldCoords.y);

        if (buildMode && Empires.selectedNation) {
            const idx = gridY * MapGenerator.width + gridX;
            const res = MapGenerator.resourceData[idx];
            if (res > 0 && Empires.selectedNation.resources.gold >= 30) {
                Empires.selectedNation.resources.gold -= 30;
                Empires.selectedNation.addDistrict("mine", gridX, gridY);
                buildMode = false;
            } else {
                alert("Can only establish Districts on resources! (Cost: 30c)");
            }
            return;
        }

        let found = false;
        Empires.nations.forEach(n => {
            n.cities.forEach(c => {
                const dx = Math.abs(c.x - gridX);
                const dy = Math.abs(c.y - gridY);
                if (dx < 5 && dy < 5) {
                    Empires.selectedNation = n;
                    showNationInfo(n);
                    found = true;
                }
            });
        });

        if (!found && Empires.selectedUnit) {
            Empires.selectedUnit.setTarget(gridX, gridY);
        }
    }

    function showNationInfo(nation) {
        document.getElementById('ui-nation-name').textContent = nation.name;
        document.getElementById('ui-nation-color').style.backgroundColor = nation.color;
        document.getElementById('ui-leader-name').textContent = nation.leader.name;

        // Territory calculation: count owned pixels
        let pixels = 0;
        for (let i = 0; i < Empires.territoryMap.length; i++) {
            if (Empires.territoryMap[i] === nation.id) pixels++;
        }
        document.getElementById('ui-territory').textContent = (pixels * 0.0001).toFixed(2) + " km²";
        document.getElementById('ui-stability').textContent = nation.stability + "%";

        // Sync sliders
        const city = nation.cities[0];
        if (city) {
            zoneR.value = Math.floor(city.zoning.r * 100);
            zoneC.value = Math.floor(city.zoning.c * 100);
            zoneI.value = Math.floor(city.zoning.i * 100);
            rVal.textContent = zoneR.value + "%";
            cVal.textContent = zoneC.value + "%";
            iVal.textContent = zoneI.value + "%";
        }

        nationOverlay.classList.remove('hidden');
    }

    async function startGame() {
        titleScreen.classList.add('hidden');
        const loadingOverlay = document.getElementById('loading-overlay');
        const progressBar = document.getElementById('progress-bar');
        const loadingStatus = document.getElementById('loading-status');

        loadingOverlay.classList.remove('hidden');

        const mapWidth = 3840;
        const mapHeight = 2160;

        const genModeInput = document.getElementById('gen-mode');

        // SMART PARSER for final generation parameters
        const seedValue = worldSeedInput.value || "WORLD";
        const seedParts = seedValue.split('#');
        const seedBase = seedParts[0];

        // Default values from UI
        let tectonicPlates = parseInt(continentCountInput.value);
        let globalTemp = parseInt(globalTempInput.value) / 100;
        let continentalUplift = parseInt(continentalUpliftInput.value) / 100;
        let seaLevel = parseInt(seaLevelInput.value) / 100;

        // Override from seed if present
        if (seedParts.length > 1) {
            const params = seedParts[1].split('-');
            if (params.length >= 1) tectonicPlates = parseInt(params[0]);
            if (params.length >= 2) globalTemp = parseInt(params[1]) / 100;
            if (params.length >= 3) continentalUplift = parseInt(params[2]) / 100;
            if (params.length >= 4) seaLevel = parseInt(params[3]) / 100;
        }

        const mapSettings = {
            width: mapWidth,
            height: mapHeight,
            globalTemp: globalTemp,
            continentCount: tectonicPlates,
            continentalUplift: continentalUplift,
            seaLevel: seaLevel,
            genMode: genModeInput.value || 'realistic',
            seed: seedBase
        };

        if (typeof Renderer !== 'undefined') Renderer.init();

        if (typeof MapGenerator !== 'undefined') {
            await MapGenerator.generate(mapSettings, (progress, status) => {
                progressBar.style.width = (progress * 100) + "%";
                loadingStatus.textContent = status;
            });
        }

        if (typeof Renderer !== 'undefined') {
            Renderer.calculateMinZoom();
            Renderer.camera.x = MapGenerator.width / 2;
            Renderer.camera.y = MapGenerator.height / 2;
            Renderer.camera.zoom = Renderer.camera.minZoom;
            Renderer.needsCacheUpdate = true;
        }

        if (typeof Empires !== 'undefined') {
            Empires.init();
            Empires.selectedNation = Empires.nations[0];
        }

        loadingOverlay.classList.add('hidden');
        inGameUI.classList.remove('hidden');
        isPlaying = true;
        updateTimeDisplay();
        requestAnimationFrame(gameLoop);
    }

    let lastTime = 0;
    function gameLoop(timestamp) {
        if (!isPlaying) return;
        const deltaTime = timestamp - lastTime;
        lastTime = timestamp;

        if (typeof Empires !== 'undefined') {
            Empires.update(deltaTime * gameSpeed);
            const goldStat = document.getElementById('stat-gold');
            if (goldStat && Empires.nations[0]) {
                goldStat.textContent = Math.floor(Empires.nations[0].resources.gold).toLocaleString();
            }
        }

        // --- Temporal Cycle (1s = 1 day) ---
        if (gameSpeed > 0) {
            gameTime.timer += deltaTime * gameSpeed;
            if (gameTime.timer >= 1000) {
                const daysPassed = Math.floor(gameTime.timer / 1000);
                gameTime.timer %= 1000;

                for (let i = 0; i < daysPassed; i++) {
                    gameTime.days++;
                    if (gameTime.days > 30) { // Simple 30-day months
                        gameTime.days = 1;
                        gameTime.month++;
                        if (gameTime.month >= 12) {
                            gameTime.month = 0;
                            gameTime.year++;
                        }
                    }
                    // Update average moisture daily
                    if (typeof MapGenerator !== 'undefined' && MapGenerator.avgMoistureData) {
                        MapGenerator.updateAverageMoisture();
                    }
                }
                updateTimeDisplay();
            }
        }

        if (typeof MapGenerator !== 'undefined' && MapGenerator.mapData) {
            // MapGenerator.updateEcologicalSimulation(deltaTime * gameSpeed);
            updateEcoMetrics();
        }
        if (typeof Renderer !== 'undefined') {
            Renderer.updateCamera(deltaTime);
            Renderer.draw();
        }
        requestAnimationFrame(gameLoop);
    }

    function updateEcoMetrics() {
        if (typeof Renderer === 'undefined' || typeof MapGenerator === 'undefined' || !MapGenerator.mapData) return;
        const ecoPanel = document.getElementById('eco-panel');
        if (ecoPanel.classList.contains('hidden')) return;

        // Get world metrics at camera center
        const worldPos = { x: Renderer.camera.x, y: Renderer.camera.y };
        const idx = Math.floor(worldPos.y) * MapGenerator.width + Math.floor(worldPos.x);

        if (idx >= 0 && idx < MapGenerator.mapData.length) {
            const windX = MapGenerator.windX ? MapGenerator.windX[idx] : 0;
            const windY = MapGenerator.windY ? MapGenerator.windY[idx] : 0;
            const windSpeed = Math.sqrt(windX * windX + windY * windY) * 10;
            const rawQ = MapGenerator.moistureData ? MapGenerator.moistureData[idx] : 0;
            const rawT = MapGenerator.tempData ? MapGenerator.tempData[idx] : 0;

            // Physical Relative Humidity: Must match mapGenerator's physics
            const qSat = Math.exp(rawT * 2.2) * 0.22;
            const relHumidity = Math.min(1.0, rawQ / (qSat + 0.0001));

            // rainData is now stored internally as mm/year
            const precip = MapGenerator.rainData ? Math.round(MapGenerator.rainData[idx]) : 0;
            const rawElev = MapGenerator.elevData ? MapGenerator.elevData[idx] : 0;
            const sl = MapGenerator.SEA_LEVEL;
            const displayElev = (rawElev - sl) * 8848;
            const displayTemp = rawT * 70 - 20;

            document.getElementById('val-wind').textContent = windSpeed.toFixed(1) + " m/s";
            document.getElementById('val-moisture').textContent = Math.round(relHumidity * 100) + "%";
            document.getElementById('val-precip').textContent = precip + " mm/year";
            document.getElementById('val-elev').textContent = Math.round(displayElev) + " m";
            document.getElementById('val-temp').textContent = Math.round(displayTemp) + "°C";
        }
    }

    function updateTimeDisplay() {
        const dateStr = `Year ${gameTime.year}, ${months[gameTime.month]} ${gameTime.days.toString().padStart(2, '0')}`;
        document.getElementById('stat-date').textContent = dateStr;
    }
});