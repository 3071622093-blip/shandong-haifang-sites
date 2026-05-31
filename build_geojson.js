const fs = require('fs');
const path = require('path');
const https = require('https');

const SITES_FILE = path.join(__dirname, 'sites_raw.json');
const GEOJSON_FILE = path.join(__dirname, 'haifang_sites.geojson');
const GEOCODE_CACHE_FILE = path.join(__dirname, 'geocode_cache.json');

const AMAP_KEY = '6704c66d69ffff76c7e68dc7905a12ff';

const SHANDONG_BOUNDS = {
    minLng: 114.8,
    maxLng: 122.7,
    minLat: 34.4,
    maxLat: 38.4,
};

function isInShandong(lng, lat) {
    return lng >= SHANDONG_BOUNDS.minLng && lng <= SHANDONG_BOUNDS.maxLng &&
           lat >= SHANDONG_BOUNDS.minLat && lat <= SHANDONG_BOUNDS.maxLat;
}

const typeColors = {
    '都司': '#FF0000',
    '海防营': '#FF4500',
    '卫城': '#FF8C00',
    '千户所': '#FFD700',
    '百户所': '#32CD32',
    '巡检司': '#00CED1',
    '寨': '#4169E1',
    '墩': '#8A2BE2',
    '堡': '#FF69B4',
    '炮台': '#DC143C',
    '其他': '#808080',
};

const typeIcons = {
    '都司': 'castle',
    '海防营': 'camp',
    '卫城': 'fort',
    '千户所': 'fort',
    '百户所': 'fort',
    '巡检司': 'office',
    '寨': 'village',
    '墩': 'tower',
    '堡': 'shield',
    '炮台': 'cannon',
    '其他': 'marker',
};

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function geocodeAmap(address) {
    return new Promise((resolve, reject) => {
        const encodedAddr = encodeURIComponent(address);
        const url = `https://restapi.amap.com/v3/geocode/geo?address=${encodedAddr}&key=${AMAP_KEY}&output=JSON`;

        https.get(url, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    const result = JSON.parse(data);
                    if (result.status === '1' && result.geocodes && result.geocodes.length > 0) {
                        const geo = result.geocodes[0];
                        const [lng, lat] = geo.location.split(',').map(Number);
                        resolve({
                            lng, lat,
                            formatted_address: geo.formatted_address,
                            level: geo.level,
                            district: geo.district || '',
                        });
                    } else {
                        resolve(null);
                    }
                } catch (e) {
                    resolve(null);
                }
            });
        }).on('error', (e) => {
            resolve(null);
        });
    });
}

async function batchGeocode(sites) {
    let cache = {};
    if (fs.existsSync(GEOCODE_CACHE_FILE)) {
        cache = JSON.parse(fs.readFileSync(GEOCODE_CACHE_FILE, 'utf-8'));
    }

    let geocoded = 0;
    let failed = 0;
    let cached = 0;

    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const address = site.location;

        if (!address) {
            site.coordinates = null;
            site.geocodeStatus = 'no_address';
            failed++;
            continue;
        }

        const cacheKey = address;
        if (cache[cacheKey]) {
            const cachedCoord = cache[cacheKey];
            if (cachedCoord.lng === 0 || isInShandong(cachedCoord.lng, cachedCoord.lat)) {
                site.coordinates = cachedCoord;
                site.geocodeStatus = 'cached';
                cached++;
                continue;
            }
        }

        let result = null;

        const attempts = [
            () => geocodeAmap(address),
            () => geocodeAmap(simplifyAddress(address)),
            () => geocodeAmap(`山东省${address}`),
            () => geocodeAmap(`山东省${site.city}${site.district}`),
        ];

        for (const attempt of attempts) {
            result = await attempt();
            if (result && isInShandong(result.lng, result.lat)) {
                break;
            }
            result = null;
        }

        if (result) {
            const isApproximate = result.formatted_address &&
                !address.includes(result.formatted_address.substring(0, 4));
            const coord = {
                lng: result.lng,
                lat: result.lat,
                formatted_address: result.formatted_address || '',
                approximate: isApproximate,
            };
            site.coordinates = coord;
            site.geocodeStatus = isApproximate ? 'approximate' : 'success';
            cache[cacheKey] = coord;
            geocoded++;
        } else {
            site.coordinates = null;
            site.geocodeStatus = 'failed';
            failed++;
        }

        // Rate limit: 5 requests per second for free tier
        if ((i + 1) % 5 === 0) {
            await sleep(200);
        }

        // Save cache periodically
        if ((i + 1) % 50 === 0) {
            fs.writeFileSync(GEOCODE_CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
            console.log(`  进度: ${i + 1}/${sites.length} (成功: ${geocoded}, 缓存: ${cached}, 失败: ${failed})`);
        }
    }

    fs.writeFileSync(GEOCODE_CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');

    console.log(`\n坐标匹配完成:`);
    console.log(`  成功匹配: ${geocoded}`);
    console.log(`  缓存命中: ${cached}`);
    console.log(`  匹配失败: ${failed}`);

    return sites;
}

function simplifyAddress(address) {
    let addr = address;
    addr = addr.replace(/[东西南北]\d+米/g, '');
    addr = addr.replace(/\d+米/g, '');
    addr = addr.replace(/约\d+/g, '');
    addr = addr.replace(/距.*?千米/g, '');
    addr = addr.replace(/距.*?公里/g, '');
    const match = addr.match(/^(.+?[镇乡村街道])/);
    if (match) {
        return match[1];
    }
    return addr;
}

function buildGeoJSON(sites) {
    const features = sites.map(site => {
        const coordinates = site.coordinates
            ? [site.coordinates.lng, site.coordinates.lat]
            : [0, 0];

        return {
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: coordinates,
            },
            properties: {
                name: site.name,
                type: site.type,
                location: site.location,
                era: site.era,
                protectionLevel: site.protectionLevel,
                description: site.description,
                history: site.history,
                city: site.city,
                district: site.district,
                color: typeColors[site.type] || '#808080',
                icon: typeIcons[site.type] || 'marker',
                approximate: site.coordinates ? site.coordinates.approximate : true,
                geocodeStatus: site.geocodeStatus || 'unknown',
            },
        };
    });

    const validFeatures = features;

    const geojson = {
        type: 'FeatureCollection',
        name: '山东明清海防遗址',
        description: '山东省明清时期海防遗址调查数据，包含都司、营、卫、所、巡检司、寨/屯、墩、堡、炮台等类型',
        source: '《山东明清海防遗址调查报告》山东省水下考古研究中心编著',
        crs: {
            type: 'name',
            properties: {
                name: 'urn:ogc:def:crs:OGC:1.3:CRS84',
            },
        },
        features: validFeatures,
    };

    return geojson;
}

async function main() {
    console.log('读取遗址数据...');
    const sites = JSON.parse(fs.readFileSync(SITES_FILE, 'utf-8'));
    console.log(`共 ${sites.length} 处遗址`);

    console.log('\n开始匹配坐标（使用高德地图API）...');
    const geocodedSites = await batchGeocode(sites);

    console.log('\n构建GeoJSON...');
    const geojson = buildGeoJSON(geocodedSites);

    fs.writeFileSync(GEOJSON_FILE, JSON.stringify(geojson, null, 2), 'utf-8');
    console.log(`\nGeoJSON文件已保存到: ${GEOJSON_FILE}`);

    // Statistics
    const total = geojson.features.length;
    const withCoords = geojson.features.filter(f => f.geometry.coordinates[0] !== 0).length;
    const approximate = geojson.features.filter(f => f.properties.approximate).length;
    const exact = withCoords - approximate;

    console.log(`\n=== 最终统计 ===`);
    console.log(`总遗址数: ${total}`);
    console.log(`有坐标数据: ${withCoords}`);
    console.log(`  精确坐标: ${exact}`);
    console.log(`  近似坐标: ${approximate}`);
    console.log(`无坐标数据: ${total - withCoords}`);

    // Type distribution
    const typeDist = {};
    for (const f of geojson.features) {
        typeDist[f.properties.type] = (typeDist[f.properties.type] || 0) + 1;
    }
    console.log('\n=== 遗址类型分布 ===');
    for (const [type, count] of Object.entries(typeDist).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${type}: ${count}`);
    }

    // City distribution
    const cityDist = {};
    for (const f of geojson.features) {
        cityDist[f.properties.city] = (cityDist[f.properties.city] || 0) + 1;
    }
    console.log('\n=== 城市分布 ===');
    for (const [city, count] of Object.entries(cityDist).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${city}: ${count}`);
    }
}

main().catch(console.error);
