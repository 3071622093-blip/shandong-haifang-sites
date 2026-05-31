const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');

const HTML_DIR = __dirname;
const OUTPUT_FILE = path.join(__dirname, 'sites_raw.json');

const htmlFiles = fs.readdirSync(HTML_DIR)
    .filter(f => f.endsWith('.html'))
    .sort();

const categoryNames = [
    '都司遗址', '营城遗址', '卫城遗址', '卫遗址',
    '千户所城遗址', '千户所遗址', '百户所城遗址', '百户所遗址',
    '巡检司遗址', '寨/屯遗址', '寨遗址', '墩遗址',
    '堡遗址', '炮台遗址', '其他遗址'
];

const categoryToType = {
    '都司遗址': '都司', '营城遗址': '海防营',
    '卫城遗址': '卫城', '卫遗址': '卫城',
    '千户所城遗址': '千户所', '千户所遗址': '千户所',
    '百户所城遗址': '百户所', '百户所遗址': '百户所',
    '巡检司遗址': '巡检司',
    '寨/屯遗址': '寨', '寨遗址': '寨',
    '墩遗址': '墩', '堡遗址': '堡',
    '炮台遗址': '炮台', '其他遗址': '其他',
};

const shandongDistricts = {
    '东营市': ['东营区', '河口区', '垦利区', '利津县', '广饶县'],
    '潍坊市': ['潍城区', '寒亭区', '坊子区', '奎文区', '临朐县', '昌乐县', '青州市', '诸城市', '寿光市', '安丘市', '高密市', '昌邑市'],
    '烟台市': ['芝罘区', '福山区', '牟平区', '莱山区', '蓬莱区', '龙口市', '莱阳市', '莱州市', '招远市', '栖霞市', '海阳市', '长岛县'],
    '威海市': ['环翠区', '文登区', '荣成市', '乳山市'],
    '青岛市': ['市南区', '市北区', '黄岛区', '崂山区', '李沧区', '城阳区', '即墨区', '胶州市', '平度市', '莱西市', '崪山区'],
    '日照市': ['东港区', '岚山区', '五莲县', '莒县'],
    '滨州市': ['滨城区', '沾化区', '邹平市', '惠民县', '阳信县', '无棣县', '博兴县'],
};

const districtToCity = {};
for (const [city, districts] of Object.entries(shandongDistricts)) {
    for (const dist of districts) {
        districtToCity[dist] = city;
    }
}

function inferCityFromLocation(location) {
    if (!location) return { city: '', district: '' };
    for (const [district, city] of Object.entries(districtToCity)) {
        if (location.includes(district)) {
            return { city, district };
        }
    }
    return { city: '', district: '' };
}

function inferCityFromDistrict(district) {
    if (!district) return '';
    for (const [dist, city] of Object.entries(districtToCity)) {
        if (district.includes(dist) || dist.includes(district)) {
            return city;
        }
    }
    return '';
}

function isSiteName(text) {
    if (!text || text.length < 3) return false;
    const excludePatterns = [
        '山东明清海防', '本报告', '国家重点', '科学出版社', '内容简介', '图书在版',
        '编委会', '凡例', '目录', '上篇', '中篇', '下篇',
        '副延章', '概述', '调查', '田野调查', '初步研究',
        '海防体系综述', '调查工作概况', '海防遗址研究',
        '山东海防地理', '明清时期山东海防', '既往工作',
        '海防背景', '海防建设概况', '海防设施分类',
        '调查背景', '调查队伍', '工作方法', '主要发现', '调查收获',
    ];
    for (const p of excludePatterns) {
        if (text.includes(p)) return false;
    }
    if (/^第[一二三四五六七八九十]+章/.test(text)) return false;
    if (/^[一二三四五六七八九十]+\s/.test(text) && text.includes('海防遗址')) return false;
    if (/^[（(][一二三四五六七八九十]+[）)]/.test(text)) return false;
    if (categoryNames.includes(text)) return false;
    if (/^[一二三四五六七八九十]+$/.test(text)) return false;
    if (text === '序' || text === '二' || text === '三' || text === '四' || text === '五' || text === '六') return false;

    if (text.endsWith('遗址') || text.endsWith('（遗址）')) return true;
    if (/[所卫寨墩堡台]（遗址）$/.test(text)) return true;
    if (/[所卫]遗址$/.test(text)) return true;
    return false;
}

function parseAllFiles() {
    const allSites = [];
    let currentCity = '';
    let currentDistrict = '';
    let currentCategory = '';

    for (const file of htmlFiles) {
        const filePath = path.join(HTML_DIR, file);
        const html = fs.readFileSync(filePath, 'utf-8');
        const $ = cheerio.load(html);

        const elements = $('body').children().toArray();

        let pastTOC = false;

        for (let i = 0; i < elements.length; i++) {
            const el = $(elements[i]);
            const tag = el.get(0).tagName;
            const text = el.text().trim();

            if (!text || tag === 'img') continue;

            const chapterMatch = text.match(/^第([一二三四五六七八九十]+章)\s*(.+?)海防遗址/);
            if (chapterMatch && tag === 'h1') {
                const chapterContent = chapterMatch[2];
                if (!chapterContent.includes('研究')) {
                    currentCity = chapterContent.replace(/[、，].*/g, '');
                    if (currentCity.includes('东营')) currentCity = '东营市';
                    if (currentCity.includes('潍坊')) currentCity = '潍坊市';
                }
                pastTOC = true;
                continue;
            }

            const chapterMatch2 = text.match(/^第([一二三四五六七八九十]+)章海防遗址(.+)/);
            if (chapterMatch2 && tag === 'h1') {
                const chapterContent = chapterMatch2[2];
                if (!chapterContent.includes('研究')) {
                    currentCity = chapterContent;
                    if (currentCity.includes('东营')) currentCity = '东营市';
                    if (currentCity.includes('潍坊')) currentCity = '潍坊市';
                }
                pastTOC = true;
                continue;
            }

            const distMatch = text.match(/^[一二三四五六七八九十]+\s+(.+?市|.+?区|.+?县)海防遗址/);
            if (distMatch && tag === 'h1') {
                currentDistrict = distMatch[1];
                pastTOC = true;
                continue;
            }

            const subCatMatch = text.match(/^[（(][一二三四五六七八九十]+[）)]\s*(.+)/);
            if (subCatMatch && tag === 'h1') {
                const catText = subCatMatch[1].trim();
                if (categoryNames.includes(catText)) {
                    currentCategory = catText;
                }
                pastTOC = true;
                continue;
            }

            if (tag === 'h1' && categoryNames.includes(text)) {
                currentCategory = text;
                pastTOC = true;
                continue;
            }

            if (!pastTOC) continue;

            if (tag === 'h1' && isSiteName(text)) {
                const site = parseSiteEntry($, elements, i, text);
                if (site) {
                    const inferred = inferCityFromLocation(site.location);
                    site.city = inferred.city || currentCity;
                    site.district = inferred.district || currentDistrict;
                    if (site.city === '清代' || site.city.includes('研究')) {
                        const fromDist = inferCityFromDistrict(site.district);
                        if (fromDist) site.city = fromDist;
                    }
                    site.type = determineSiteType(site.name, currentCategory);
                    allSites.push(site);
                }
                continue;
            }
        }
    }

    return allSites;
}

function parseSiteEntry($, elements, startIdx, siteName) {
    const cleanName = siteName
        .replace(/（遗址）/g, '')
        .replace(/\s+/g, '')
        .trim();

    const site = {
        name: cleanName,
        location: '',
        era: '',
        protectionLevel: '',
        description: '',
        history: '',
    };

    let foundDescription = false;
    let foundHistory = false;
    let descriptionParts = [];
    let historyParts = [];
    let allTextParts = [];

    for (let j = startIdx + 1; j < elements.length && j < startIdx + 80; j++) {
        const el = $(elements[j]);
        const tag = el.get(0).tagName;
        const text = el.text().trim();

        if (!text || tag === 'img') continue;

        if (tag === 'h1') {
            if (isSiteName(text)) break;
            if (categoryNames.includes(text)) break;
            if (text.match(/^[一二三四五六七八九十]+\s+.+海防遗址/)) break;
            if (text.match(/^第[一二三四五六七八九十]+章/)) break;
            if (text.match(/^[（(][一二三四五六七八九十]+[）)]/)) break;
        }

        if (isImageCaption(text)) continue;

        allTextParts.push(text);

        if (text.includes('位置') && text.includes('始设年代')) {
            const locMatch = text.match(/位置\s+(.+?)(?:始设年代|$)/);
            if (locMatch) site.location = locMatch[1].trim();
            const eraMatch = text.match(/始设年代\s*(.+?)(?:文保级别|$)/);
            if (eraMatch) site.era = eraMatch[1].trim();
            const protMatch = text.match(/文保级别\s*(.*)/);
            if (protMatch) site.protectionLevel = protMatch[1].trim();
            continue;
        }

        if (text.match(/^位置\s/) || text === '位置') {
            const locText = text.replace(/^位置\s*/, '').trim();
            if (locText) site.location = locText;
            continue;
        }

        if (text.match(/^始设年代\s/) || text === '始设年代') {
            const eraText = text.replace(/^始设年代\s*/, '').trim();
            const protMatch = eraText.match(/文保级别\s*(.*)/);
            if (protMatch) {
                site.era = eraText.substring(0, eraText.indexOf('文保级别')).trim();
                site.protectionLevel = protMatch[1].trim();
            } else {
                site.era = eraText;
            }
            continue;
        }

        if (text.match(/^文保级别\s/) && !site.protectionLevel) {
            site.protectionLevel = text.replace(/^文保级别\s*/, '').trim();
            continue;
        }

        if (text.match(/^概况\s*/) || text === '概况') {
            foundDescription = true;
            const descText = text.replace(/^概况\s*/, '').trim();
            if (descText) descriptionParts.push(descText);
            continue;
        }

        if (text.match(/^历史沿革/) || text.match(/^历史资料/)) {
            foundHistory = true;
            const histText = text.replace(/^历史沿革\s*/, '').replace(/^历史资料\s*/, '').trim();
            if (histText) historyParts.push(histText);
            continue;
        }

        if (foundHistory) {
            historyParts.push(text);
        } else if (foundDescription) {
            descriptionParts.push(text);
        }
    }

    if (!site.location) {
        for (const part of allTextParts) {
            const m = part.match(/位置\s+(.+?)(?:始设年代|$)/);
            if (m) { site.location = m[1].trim(); break; }
        }
    }
    if (!site.era) {
        for (const part of allTextParts) {
            const m = part.match(/始设年代\s*(.+?)(?:文保级别|$)/);
            if (m) { site.era = m[1].trim(); break; }
        }
    }
    if (!site.protectionLevel) {
        for (const part of allTextParts) {
            const m = part.match(/文保级别\s*(.*)/);
            if (m && m[1].trim()) { site.protectionLevel = m[1].trim(); break; }
            if (part.includes('已消失')) { site.protectionLevel = '已消失'; break; }
            if (part.includes('尚未核定为文物保护单位')) { site.protectionLevel = '尚未核定为文物保护单位'; break; }
        }
    }

    if (site.location) {
        site.location = site.location.replace(/始设年代.*/g, '').replace(/文保级别.*/g, '').trim();
    }
    if (site.era) {
        site.era = site.era.replace(/文保级别.*/g, '').trim();
    }

    site.description = cleanText(descriptionParts.join('').trim());
    site.history = cleanText(historyParts.join('').trim());

    return site;
}

function isImageCaption(text) {
    if (!text) return true;
    const captionKeywords = ['位置图', '卫星图', '现状', '近景', '全景', '夯土',
        '摄）', '东侧', '西侧', '北侧', '南侧', '航拍', '地图',
        '局部', '发掘', '剖面', '环境', '遗物', '标本', '采集'];
    return captionKeywords.some(k => text.includes(k)) && text.length < 30;
}

function cleanText(text) {
    return text
        .replace(/[\u0000-\u001F]/g, '')
        .replace(/\s+/g, '')
        .replace(/①|②|③|④|⑤/g, '')
        .trim();
}

function determineSiteType(name, subCategory) {
    if (name.includes('都司') && !name.includes('巡检司')) return '都司';
    if (name.includes('营寨') || (name.includes('营') && name.includes('寨') && !name.includes('巡检'))) return '海防营';
    if (name.includes('营城') || name === '登州营') return '海防营';
    if (name.match(/.+卫城/) || name.match(/.+卫遗址/) || (name.includes('卫') && !name.includes('所') && !name.includes('巡检'))) return '卫城';
    if (name.includes('千户所')) return '千户所';
    if (name.includes('所城') || name.includes('百户所') || name.match(/.+寨所城/)) return '百户所';
    if (name.includes('巡检司')) return '巡检司';
    if (name.includes('炮台')) return '炮台';
    if (name.includes('墩')) return '墩';
    if (name.includes('堡') && !name.includes('堡垒')) return '堡';
    if (name.includes('寨') && !name.includes('所城')) return '寨';

    if (subCategory && categoryToType[subCategory]) {
        return categoryToType[subCategory];
    }

    return '其他';
}

function main() {
    console.log('开始解析HTML文件...');
    console.log(`找到 ${htmlFiles.length} 个HTML文件`);

    const sites = parseAllFiles();

    console.log(`\n解析完成，共提取 ${sites.length} 处遗址`);

    const typeCount = {};
    const cityCount = {};
    const districtCount = {};
    let withLocation = 0;
    let withEra = 0;
    let withDesc = 0;

    for (const site of sites) {
        typeCount[site.type] = (typeCount[site.type] || 0) + 1;
        cityCount[site.city] = (cityCount[site.city] || 0) + 1;
        districtCount[site.district] = (districtCount[site.district] || 0) + 1;
        if (site.location) withLocation++;
        if (site.era) withEra++;
        if (site.description) withDesc++;
    }

    console.log('\n=== 遗址类型统计 ===');
    for (const [type, count] of Object.entries(typeCount).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${type}: ${count}`);
    }

    console.log('\n=== 城市统计 ===');
    for (const [city, count] of Object.entries(cityCount).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${city}: ${count}`);
    }

    console.log('\n=== 区县统计 ===');
    for (const [dist, count] of Object.entries(districtCount).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${dist}: ${count}`);
    }

    console.log(`\n有位置信息: ${withLocation}/${sites.length}`);
    console.log(`有年代信息: ${withEra}/${sites.length}`);
    console.log(`有概况信息: ${withDesc}/${sites.length}`);

    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(sites, null, 2), 'utf-8');
    console.log(`\n原始数据已保存到: ${OUTPUT_FILE}`);
}

main();
