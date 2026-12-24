/*
  site.js - what every page does: the menu on small screens, the header's shadow once
  the page is scrolled, sections that appear as they're scrolled to ([data-reveal]), and
  filter forms that never submit ([data-no-submit]).
  Loaded at the end of each page, so the header and sections are there.
*/
(function () {
  'use strict';

  /* Mobile navigation ------------------------------------------------ */
  var toggle = document.getElementById('nav-toggle');
  var nav = document.getElementById('primary-nav');

  function closeNav() {
    nav.removeAttribute('data-open');
    toggle.setAttribute('aria-expanded', 'false');
  }

  toggle.addEventListener('click', function () {
    if (nav.getAttribute('data-open') === 'true') {
      closeNav();
    } else {
      nav.setAttribute('data-open', 'true');
      toggle.setAttribute('aria-expanded', 'true');
    }
  });

  nav.addEventListener('click', function (event) {
    if (event.target.closest('a')) { closeNav(); }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && nav.getAttribute('data-open') === 'true') {
      closeNav();
      toggle.focus();
    }
  });

  /* A form of filters: Enter must not reload the page ----------------- */
  document.addEventListener('submit', function (event) {
    if (event.target.hasAttribute('data-no-submit')) { event.preventDefault(); }
  });

  /* Header shadow once scrolled ------------------------------------- */
  var header = document.getElementById('site-header');
  var onScroll = function () {
    header.classList.toggle('is-stuck', window.scrollY > 8);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* Reveal on scroll ------------------------------------------------- */
  var targets = document.querySelectorAll('[data-reveal]');

  if (!('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Array.prototype.forEach.call(targets, function (el) { el.classList.add('is-visible'); });
    return;
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

  Array.prototype.forEach.call(targets, function (el) { observer.observe(el); });
}());
