// ==UserScript==
// @name                jpmarumaru 羅馬拼音歌詞
// @namespace           Anong0u0
// @version             0.1.1
// @description         讓歌詞能以羅馬拼音形式出現
// @author              Anong0u0
// @match               *://www.jpmarumaru.com/*
// @icon                https://www.google.com/s2/favicons?sz=64&domain=jpmarumaru.com
// @grant               none
// @license             MIT
// ==/UserScript==

String.prototype.replaceRegex = function(k, v) { return this.replace(new RegExp(k, "gm"), v) }
const ROMAJI_KANA_ARR = "xtsu=っ|ッ,shi=し|シ,chi=ち|チ,tsu=つ|ツ,ka=か|カ,ki=き|キ,ku=く|ク,ke=け|ケ,ko=こ|コ,ga=が|ガ,gi=ぎ|ギ,gu=ぐ|グ,ge=げ|ゲ,go=ご|ゴ,sa=さ|サ,su=す|ス,se=せ|セ,so=そ|ソ,za=ざ|ザ,ji=じ|ジ,zu=ず|ズ,ze=ぜ|ゼ,zo=ぞ|ゾ,ta=た|タ,te=て|テ,to=と|ト,da=だ|ダ,dzi=ぢ|ヂ,dzu=づ|ヅ,de=で|デ,do=ど|ド,na=な|ナ,ni=に|ニ,nu=ぬ|ヌ,ne=ね|ネ,no=の|ノ,ha=は|ハ,hi=ひ|ヒ,fu=ふ|フ,he=へ|ヘ,ho=ほ|ホ,pa=ぱ|パ,pi=ぴ|ピ,pu=ぷ|プ,pe=ぺ|ペ,po=ぽ|ポ,ba=ば|バ,bi=び|ビ,bu=ぶ|ブ,be=べ|ベ,bo=ぼ|ボ,ma=ま|マ,mi=み|ミ,mu=む|ム,me=め|メ,mo=も|モ,ra=ら|ラ,ri=り|リ,ru=る|ル,re=れ|レ,ro=ろ|ロ,wa=わ|ワ,wi=ゐ|ヰ,we=ゑ|ヱ,wo=を|ヲ,va=ゔぁ|ヴァ,vi=ゔぃ|ヴィ,ve=ゔぇ|ヴェ,vo=ゔぉ|ヴォ,vu=ゔ|ヴ,n=ん|ン,xa=ぁ|ァ,xi=ぃ|ィ,xu=ぅ|ゥ,xe=ぇ|ェ,xo=ぉ|ォ,xya=ゃ|ャ,xyu=ゅ|ュ,xyo=ょ|ョ,ya=や|ヤ,yu=ゆ|ユ,yo=よ|ヨ,a=あ|ア,i=い|イ,u=う|ウ,e=え|エ,o=お|オ,h=っ|ッ,-=ー".split(",").map((e) => e.split("="))
const KANA_REPLACE_ARR = "fux([aieo])=f$1,ixy=y,(s|c)hy=$1h,dzu=zu,(dz|j)y?=j,xtsu([rtpsdfghjkbm])=$1$1,xtsuc=tc,x=~".split(",").map((e) => e.split("="))
String.prototype.toRomaji = function()
{
    let kana = this
    kana = kana.replace(/([んン])([あいうえおやゆよアイウエオヤユヨ])/gm, "$1'$2")

    ROMAJI_KANA_ARR.forEach((arr) => { kana = kana.replaceRegex(arr[1], arr[0]) })

    KANA_REPLACE_ARR.forEach((arr) => { kana = kana.replaceRegex(arr[0], arr[1]) })
    return kana
}
Node.prototype.getKanaLyrics = function()
{
    const temp = this.cloneNode(true)
    temp.querySelectorAll("rb").forEach(e => e.remove())
    return temp.innerText
}

const lyricsStore =
{
    romaji: document.createElement("div"),
    romaji2: document.createElement("div")
}
lyricsStore.romaji.style = "font-size: 1.6em;overflow: hidden;margin-top:15px;margin-bottom:-10px;color:white"
lyricsStore.romaji2.style = "font-size: 1.6em;overflow: hidden;margin-top:5px"
const ly = document.querySelector("#LyricsCycle"),
    ly2 = document.querySelector("#LyricsCycle2"),
    ch = document.querySelector("#LyricsTranslate_zh")
ly.insertAdjacentElement("beforebegin", lyricsStore.romaji)
ly2.insertAdjacentElement("beforebegin", lyricsStore.romaji2)

new MutationObserver((e) =>
{
    e.forEach((ele) =>
    {
        if (ele.type == "attributes")
        {
            lyricsStore.romaji.style.color = ly.style.color
            lyricsStore.romaji2.style.color = ly2.style.color
            lyricsStore.romaji2.style.display = ch.style.display == "none" ? "block" : "none"
        }
        else if (ele.addedNodes.length != 0 && ele.target.id.startsWith("LyricsCycle"))
        {
            ele = ele.target
            if (lyricsStore[ele.id] != ele.innerText)
            {
                lyricsStore[ele.id] = ele.innerText

                const ly = ele.getKanaLyrics()
                let rmj = ly.toRomaji()
                if(rmj.match(/[^\u0000-\u4000\uf000-\uffff]/))
                {
                    const div = document.createElement("div")
                    div.innerHTML = json.LyricsYomi[json.Lyrics.indexOf(ly)]
                    rmj = div.getKanaLyrics().toRomaji()
                }

                if (ele.id == "LyricsCycle") lyricsStore.romaji.innerText = rmj
                else lyricsStore.romaji2.innerText = rmj
            }
        }
    })
}).observe(document.querySelector("div#divLyrics"),
{
    subtree: true,
    childList: true,
    attributes: true
})

