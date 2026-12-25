# Infinitum 🌈

A WebXR game for Meta Quest. Play it at https://2slidemaster2-boop.github.io/infinitum/

Step 1: hand tracking (controllers work too), passthrough room collision (plane + mesh detection, floor always solid) and no-gravity rainbow dots you grab, throw and bounce off your real walls. Round 3: 50 extra-tiny dots that lightly stick together and barely move when pushed. Bounces play music 🎵.

Open the link on a PC or phone for a preview room (drag the dot to throw it).

## Hands 🖐️

A separate project in `hands/`: a camera page that tracks both hands and names the finger pattern (peace, thumbs up, rock on…). Open it at https://2slidemaster2-boop.github.io/infinitum/hands/ on a phone or PC. The video never leaves the device. Other pages can listen for the `handpattern` event.
