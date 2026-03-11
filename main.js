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

    const mapSizeInput = document.getElementById('map-size');
    const noiseScaleInput = document.getElementById('noise-scale');
    const globalTempInput = document.getElementById('global-temp');
    const scaleVal = document.getElementById('scale-val');
    const tempVal = document.getElementById('temp-val');

    const zoneR = document.getElementById('zone-r');
    const zoneC = document.getElementById('zone-c');
    const zoneI = document.getElementById('zone-i');
    const rVal = document.getElementById('r-val');
    const cVal = document.getElementById('c-val');
    const iVal = document.getElementById('i-val');

    let isPlaying = false;
    let buildMode = false;

    // --- GUI Event Listeners ---
    noiseScaleInput?.addEventListener('input', (e) => scaleVal.textContent = e.target.value);
    globalTempInput?.addEventListener('input', (e) => {
        const v = parseInt(e.target.value);
        const celsius = Math.round(-20 + (v / 100) * 70);
        tempVal.textContent = celsius + "°C";
    });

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
            if (typeof Renderer !== 'undefined') Renderer.setMapMode(btn.getAttribute('data-mode'));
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

        const mapSize = parseInt(mapSizeInput.value);
        const mapSettings = {
            width: mapSize,
            height: mapSize,
            noiseScale: parseFloat(noiseScaleInput.value),
            globalTemp: parseInt(globalTempInput.value) / 100
        };

        if (typeof Renderer !== 'undefined') Renderer.init();

        if (typeof MapGenerator !== 'undefined') {
            await MapGenerator.generate(mapSettings, (progress, status) => {
                progressBar.style.width = (progress * 100) + "%";
                loadingStatus.textContent = status;
            });
        }

        if (typeof Empires !== 'undefined') {
            Empires.init();
            Empires.selectedNation = Empires.nations[0];
        }

        loadingOverlay.classList.add('hidden');
        inGameUI.classList.remove('hidden');
        isPlaying = true;
        requestAnimationFrame(gameLoop);
    }

    let lastTime = 0;
    function gameLoop(timestamp) {
        if (!isPlaying) return;
        const deltaTime = timestamp - lastTime;
        lastTime = timestamp;

        if (typeof Empires !== 'undefined') {
            Empires.update(deltaTime);
            const goldStat = document.getElementById('stat-gold');
            if (goldStat && Empires.nations[0]) {
                goldStat.textContent = Math.floor(Empires.nations[0].resources.gold).toLocaleString();
            }
        }
        if (typeof Renderer !== 'undefined') Renderer.draw();
        requestAnimationFrame(gameLoop);
    }
});
