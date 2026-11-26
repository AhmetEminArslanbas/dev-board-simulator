# Stepper motor dial — 28BYJ-48 + ULN2003 + potentiometer
category: Motors
difficulty: Medium

The potentiometer (A0) selects a target angle between 0–180°; the Stepper library rotates the motor there (2048 steps = 360°, 12 RPM). ULN2003 IN1–IN4 → 8–11, power 5V/GND. Turn the potentiometer while running; the red pointer on the motor and the LEDs (A–D) show the stepping sequence. Driving the motor above ~15 RPM skips steps and triggers a warning.
