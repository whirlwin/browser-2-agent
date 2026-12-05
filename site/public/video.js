// The only script on the site. CSS cannot stop a video from autoplaying, so
// for people who prefer reduced motion this stops the demo before it plays
// and leaves the controls to start it. It runs right after the <video>
// element, not deferred, so no frames play first.
(function () {
  var video = document.getElementById("demo");
  if (!video || !window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  video.removeAttribute("autoplay");
  video.autoplay = false;
  video.pause();
  video.currentTime = 0;
})();
