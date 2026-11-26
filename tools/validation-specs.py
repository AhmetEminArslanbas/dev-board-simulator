LIB = lambda *n: list(n)
BOARD2 = {'id': 'rx', 'type': 'arduino-uno', 'x': 600, 'y': 0}
TX = {'id': 'tx', 'type': 'arduino-uno', 'x': 0, 'y': 0}


def pwr(src, part, vcc='VCC', gnd='GND', gpin='GND.1'):
    return [w(f'{src}.5V', f'{part}.{vcc}'), w(f'{src}.{gpin}', f'{part}.{gnd}')]


spec('dht11-tester', [part('dht1', 'dht11', temperature=26, humidity=55)], power('dht1') + [w('uno.2', 'dht1.SDA')],
     {'title': 'DHTtester: DHT11 26 C / %55', 'source': 'DHT_sensor_library/examples/DHTtester/DHTtester.ino',
      'patches': [{'find': '#define DHTTYPE DHT22', 'replace': '#define DHTTYPE DHT11'}], 'until': '6s',
      'expect': ['Humidity: 55\\.00%\\s+Temperature: 26\\.00'], 'notExpect': ['Failed to read'],
      'note': 'Örnek DHT22 için yazılmış; yalnız DHTTYPE DHT11 yapıldı.'})

spec('fsixdof-adxl-itg', [part('acc', 'adxl345', ax=0, ay=0.5, az=0.866), part('gyro', 'itg3200', gx=10, gy=0, gz=0)],
     power('acc') + i2c('acc') + power('gyro') + i2c('gyro'),
     {'title': 'FreeSixIMU: ADXL345 + ITG3200 ham değerler', 'source': 'builtin:FreeSixRaw', 'libraries': LIB('FreeSixIMU-master'),
      'until': '6s', 'expect': ['^[0-9-]+ 12[78] 22[0-9] 14[0-9] [0-9-]+ [0-9-]+ '], 'notExpect': ['nan'],
      'note': 'FreeSixIMU getQ süzgeci sixDOF_Example döngüsünde 0.00 bastığı için (kütüphanenin Madgwick sayısal davranışı) ham değerler ve q yazdıran kısa çizim kullanıldı. ADXL: ay=0.5 g -> 128, az=0.866 g -> 222; ITG: 10 deg/s -> 144.'})

spec('hmc5883l-simple', [part('mag', 'hmc5883l', heading=90, strength=0.45, vertical=0.4)], power('mag') + i2c('mag'),
     {'title': 'HMC5883L_simple: pusula (heading 90, 0.45 Ga)', 'source': 'Arduino-HMC5883L-dev/HMC5883L_simple/HMC5883L_simple.ino',
      'libraries': LIB('Arduino-HMC5883L-dev'), 'until': '4s',
      'expect': ['Selected range: 1.3 Ga', 'Xraw = 0\\.00 Yraw = 491\\.00 Zraw = 436\\.00'], 'notExpect': ['Could not find']})

spec('tcs34725-basic', [part('color', 'tcs34725', red=200, green=100, blue=50, brightness=10)],
     [w('uno.5V', 'color.VIN'), w('uno.GND.1', 'color.GND')] + i2c('color'),
     {'title': 'Adafruit TCS34725 örneği: renk okuma', 'source': 'Adafruit_TCS34725/examples/tcs34725/tcs34725.ino',
      'libraries': LIB('Adafruit_TCS34725'), 'until': '4s', 'expect': ['Found sensor', 'R: [1-9]\\d+ G: [1-9]\\d+ B: [1-9]\\d+ C: [1-9]\\d+'],
      'notExpect': ['No TCS34725', 'R: 65535']})

spec('tfluna-i2c', [part('lidar', 'tf-luna', distance=250, amplitude=1800)], power('lidar') + i2c('lidar'),
     {'title': 'TFLI2C örneği: TF-Luna mesafe 250 cm', 'source': 'TFLI2C/example/TFLI2C_example.ino',
      'libraries': LIB('TFLI2C'), 'until': '5s', 'expect': ['Dist: 250 \\| Flux: 1800 \\| Temp: 28'], 'notExpect': ['Fail']})

spec('tfluna-adres-degistir', [part('lidar', 'tf-luna', distance=100)], power('lidar') + i2c('lidar'),
     {'title': 'Kullanıcı çizimi i2cAddresChange: TF-Luna adres 0x10 -> 0x11', 'source': 'sketch:i2cAddresChange',
      'libraries': LIB('TFLI2C'), 'until': '3s', 'expect': ['Adres degisti\\.', 'Islem tamam'], 'notExpect': ['bulunamadi'],
      'state': [{'part': 'lidar', 'key': 'address', 'kind': 'number', 'min': 17, 'max': 17}]})

spec('ms5837-example', [part('depth', 'ms5837', temperature=18, pressure=1013.25)], power('depth') + i2c('depth'),
     {'title': 'BlueRobotics MS5837 örneği', 'source': 'BlueRobotics_MS5837_Library/examples/MS5837_Example/MS5837_Example.ino',
      'libraries': LIB('BlueRobotics_MS5837_Library'), 'until': '5s',
      'expect': ['Pressure: 1013\\.\\d+ mbar', 'Temperature: 1[78]\\.\\d+ deg C', 'Depth: -?0\\.\\d+ m'], 'notExpect': ['Init failed']})

spec('ms5611-raw', [part('baro', 'ms5611', temperature=21.5, pressure=1005.4)], power('baro') + i2c('baro'),
     {'title': 'MS5611: PROM CRC ve D1/D2 dönüşümü (ham Wire çizimi)', 'source': 'builtin:Ms5611Raw', 'until': '4s',
      'expect': ['CRC ok', 'T 21\\.[45]\\d P 100[45]\\.\\d+'], 'notExpect': ['CRC bad']})

spec('mcp4725-readback', [part('dac', 'mcp4725', address='0x62')], power('dac') + i2c('dac') + [w('dac.VOUT', 'uno.A0')],
     {'title': 'Adafruit_MCP4725: VOUT A0 ile geri okunur', 'source': 'builtin:Mcp4725Readback', 'libraries': LIB('Adafruit_MCP4725'),
      'until': '3s', 'expect': ['code 0 adc 0', 'code 1024 adc 25[0-9]', 'code 2048 adc 51[0-9]', 'code 3072 adc 76[0-9]']})

spec('qtr-mini-sumo', [part('qtr', 'qtr-8rc')],
     power('qtr') + [w('uno.8', 'qtr.1'), w('uno.9', 'qtr.2'), w('uno.2', 'qtr.LEDON')],
     {'title': 'Kullanıcı çizimi mini_sumo_ilk_2_siyah_: QTR-8RC (QTRSensors, RC tipi)', 'source': 'sketch:mini_sumo_ilk_2_siyah_',
      'libraries': LIB('QTRSensors'), 'until': '8s', 'expect': ['calibre etti'],
      'inputs': [{'at': '1s', 'part': 'qtr', 'action': 'set', 'key': 'r1', 'value': 0}],
      'note': 'Çizim yalnız "calibre etti" yazar; kalibrasyon QTR kütüphanesinin RC şarj/deşarj ölçümüne dayanır.'})

spec('afmotor-trafik-araci', [part('shield', 'motor-shield'), part('bat', 'battery', voltage=9), part('mR', 'dc-motor'), part('mL', 'dc-motor'),
                              part('qa', 'qtr-8a'), part('qb', 'qtr-8a'), part('obstacle', 'slide-switch', value=1)],
     [w('bat.+', 'shield.VIN'), w('bat.-', 'uno.GND.1'), w('uno.GND.2', 'shield.GND'),
      w('uno.12', 'shield.DIR_LATCH'), w('uno.4', 'shield.DIR_CLK'), w('uno.8', 'shield.DIR_SER'), w('uno.7', 'shield.DIR_EN'),
      w('uno.11', 'shield.PWM1'), w('uno.3', 'shield.PWM2'), w('uno.5', 'shield.PWM3'), w('uno.6', 'shield.PWM4'),
      w('shield.M4A', 'mR.M+'), w('shield.M4B', 'mR.M-'), w('shield.M2A', 'mL.M+'), w('shield.M2B', 'mL.M-'),
      w('uno.5V', 'qa.VCC'), w('uno.GND.1', 'qa.GND'), w('uno.A3', 'qa.1'), w('uno.A4', 'qa.2'), w('uno.A5', 'qa.3'),
      w('uno.5V', 'qb.VCC'), w('uno.GND.1', 'qb.GND'), w('uno.A0', 'qb.1'), w('uno.A1', 'qb.2'), w('uno.A2', 'qb.3'),
      w('uno.5V', 'obstacle.1'), w('uno.GND.1', 'obstacle.3'), w('uno.9', 'obstacle.2')],
     {'title': 'Kullanıcı çizimi trafik_araci: AFMotor (L293D kalkan) ile çizgi izleyen araç', 'source': 'sketch:trafik_araci',
      'libraries': LIB('Adafruit-Motor-Shield-library-master', 'Servo-master'), 'until': '8s', 'expect': ['.'],
      'state': [{'part': 'shield', 'key': 'latch', 'kind': 'number', 'min': 0, 'max': 255}],
      'pins': [{'part': 'shield', 'pin': 'M4A', 'check': 'edges', 'min': 1, 'count': 1}]})

spec('ax12a-ping-move', [part('ax1', 'ax12a', servoId=1), part('bat', 'battery', voltage=12)],
     [w('bat.+', 'ax1.VCC'), w('bat.-', 'ax1.GND'), w('bat.-', 'mega.GND.1'), w('mega.18', 'ax1.TX'), w('mega.19', 'ax1.RX')],
     {'title': 'AX-12A: ping, goal position, present position (AX12A kütüphanesi)', 'source': 'builtin:Ax12Move', 'libraries': LIB('AX-12A'),
      'until': '4s', 'expect': ['ping 0', 'pos 512', 'moved 300'],
      'state': [{'part': 'ax1', 'key': 'position', 'kind': 'number', 'min': 300, 'max': 301}]},
     boards=[{'id': 'mega', 'type': 'arduino-mega', 'x': 0, 'y': 0}])

spec('merdiven-cikan-ax12', [part(f'ax{i}', 'ax12a', servoId=i) for i in range(5, 10)] + [part('bat', 'battery', voltage=12),
                              part('color', 'tcs34725', red=40, green=200, blue=40, brightness=10),
                              part('sonarF', 'hc-sr04', distance=60), part('sonarB', 'hc-sr04', distance=120)],
     [w('bat.+', f'ax{i}.VCC') for i in range(5, 10)] + [w('bat.-', f'ax{i}.GND') for i in range(5, 10)] + [w('bat.-', 'uno.GND.1')] +
     [w('uno.1', f'ax{i}.TX') for i in range(5, 10)] + [w('uno.0', f'ax{i}.RX') for i in range(5, 10)] +
     [w('uno.5V', 'color.VIN'), w('uno.GND.1', 'color.GND')] + i2c('color') +
     [w('uno.5V', 'sonarF.VCC'), w('uno.GND.1', 'sonarF.GND'), w('uno.11', 'sonarF.TRIG'), w('uno.10', 'sonarF.ECHO'),
      w('uno.5V', 'sonarB.VCC'), w('uno.GND.1', 'sonarB.GND'), w('uno.8', 'sonarB.TRIG'), w('uno.9', 'sonarB.ECHO')],
     {'title': 'Kullanıcı çizimi merdiven_cikan: 5 AX-12A + TCS34725 + 2 NewPing (HC-SR04)', 'source': 'sketch:merdiven_cikan',
      'libraries': LIB('NewPing', 'AX-12A', 'Adafruit_TCS34725', 'Servo-master'), 'until': '6s', 'expect': ['.'],
      'state': [{'part': f'ax{i}', 'key': 'commands', 'kind': 'number', 'min': 1} for i in range(5, 10)]})

spec('newping-hcsr04', [part('sonar', 'hc-sr04', distance=87)], [w('uno.5V', 'sonar.VCC'), w('uno.GND.1', 'sonar.GND'), w('uno.12', 'sonar.TRIG'), w('uno.11', 'sonar.ECHO')],
     {'title': 'NewPingExample: HC-SR04 87 cm', 'source': 'NewPing/examples/NewPingExample/NewPingExample.ino', 'libraries': LIB('NewPing'),
      'until': '3s', 'expect': ['Ping: 8[6-9]cm']})

spec('e32-lora-link',
     [part('e32a', 'e32'), part('e32b', 'e32')],
     [w('tx.5V', 'e32a.VCC'), w('tx.GND.1', 'e32a.GND'), w('tx.6', 'e32a.M0'), w('tx.5', 'e32a.M1'), w('tx.4', 'e32a.AUX'),
      w('tx.10', 'e32a.TXD'), w('tx.11', 'e32a.RXD'),
      w('rx.5V', 'e32b.VCC'), w('rx.GND.1', 'e32b.GND'), w('rx.6', 'e32b.M0'), w('rx.5', 'e32b.M1'), w('rx.4', 'e32b.AUX'),
      w('rx.10', 'e32b.TXD'), w('rx.11', 'e32b.RXD')],
     {'title': 'EBYTE E32: parametre okuma/yazma ve iki modül arası şeffaf mod', 'source': {'tx': 'builtin:E32Sender', 'rx': 'builtin:E32Receiver'},
      'until': '14s', 'expect': ['PARAMS C0 0 0 1A 17 44', 'PARAMS2 C0 0 1 1A 10 44', 'receiver ready', 'PING 3'],
      'notExpect': ['PING 0\\nPING 0']},
     boards=[TX, BOARD2])
