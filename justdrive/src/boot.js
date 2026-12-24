// First thing: which city? From the address (?city=), or the last one driven; otherwise (or with
// ?pick, from the menu's Change city) the picker. Then the game itself (main.js), which loads that
// city's map and settings (mapdata.js). Little City runs on its own, so picking it goes there.
import { CITIES, chosenCity, lastCity, rememberCity } from './cities.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

function start(id) {
  const c = CITIES.find((q) => q.id === id);
  rememberCity(id);
  if (c.href) {
    location.href = c.href;
    return;
  }
  // (into the address, so a reload comes back to the same city)
  if (chosenCity() !== id) history.replaceState(null, '', `?city=${id}`);
  document.title = `Just Drive: ${c.name}`;
  $('menu-title').innerHTML = `<small>Welcome to</small>${c.name}`;
  $('cities').classList.add('hidden');
  $('loading').classList.remove('hidden');
  import('./main.js');
}

function pick() {
  $('loading').classList.add('hidden');
  $('menu').classList.add('hidden'); // (the game shows it again once it's loaded)
  const list = $('city-choices');
  CITIES.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'exit';
    b.innerHTML = `<span class="exit-tab" style="background:${c.look[0]};color:#fff">${i + 1}</span><span class="exit-name">${c.name}<small>${c.blurb}</small></span><span class="go" aria-hidden="true">›</span>`;
    b.addEventListener('click', () => start(c.id));
    list.appendChild(b);
  });
  const keys = (e) => {
    const c = CITIES[Number(e.key) - 1];
    if (c) {
      removeEventListener('keydown', keys);
      start(c.id);
    }
  };
  addEventListener('keydown', keys);
  $('cities').classList.remove('hidden');
}

$('btn-city').addEventListener('click', () => {
  location.href = `${location.pathname}?pick`;
});

const chosen = chosenCity();
const last = lastCity();
if (chosen) start(chosen);
else if (!params.has('pick') && last && !CITIES.find((c) => c.id === last).href) start(last);
else pick();
