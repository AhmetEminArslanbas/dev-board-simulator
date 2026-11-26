# ESP32 DevKit V1: potentiometer (ADC) + MAX7219 8x8 matrix (SPI)
category: ESP32
difficulty: Medium

Real ESP32 firmware runs inside QEMU. The potentiometer is wired between 3V3 and GND with its wiper on GPIO34 (ADC1_CH6); the `analogRead` value and `analogReadMilliVolts` voltage are printed to the serial port. The value is drawn as a bottom-up filling bar on the MAX7219 matrix: the matrix is connected to VSPI (CLK=GPIO18, DIN=GPIO23, CS=GPIO5) and `SPI.transfer` bytes are forwarded over the bridge to the simulated module.

At the default 11 dB attenuation, the ESP32 ADC measures roughly 0–3.1 V: near the top of the potentiometer travel, the reading saturates at 4095 (just like on real hardware). The MAX7219 module requires 5 V and is powered from VIN; 3.3 V logic signals are read as HIGH on its inputs.
