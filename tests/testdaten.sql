TRUNCATE TABLE default.flows;
SET max_partitions_per_insert_block=0;
INSERT INTO default.flows (TimeReceived, SamplingRate, ExporterAddress, ExporterName, SrcAddr, DstAddr, SrcAS, DstAS, SrcCountry, DstCountry, SrcPort, DstPort, Proto, EType, Bytes, Packets)
WITH [15169,2906,16509,8075,32590,3320,13335,32934,396982] AS A, ['US','NL','DE','IE','DE','DE','US','IE','BE'] AS L, ['192.168.10.20','192.168.20.27','192.168.10.223','192.168.10.41','192.168.10.48','192.168.10.55','192.168.10.232','192.168.20.76','192.168.30.8','192.168.20.90'] AS G, [90000,60000,9000,8000,8000,9000,900,300,3000,60] AS W
SELECT now() - toUInt32(pow(rand(1)/4294967295, 1) * 86400 * 30) - (intDiv(number,2)%2) AS t, 1, toIPv6('::ffff:172.18.0.1'), 'UDM-SE',
 if(number%2=0, z, g), if(number%2=0, g, z), if(number%2=0, a, 0), if(number%2=0, 0, a), if(number%2=0, l, '\0\0'), if(number%2=0,'\0\0', l), if(number%2=0, 443, p), if(number%2=0, p, 443), if(k%5=0,17,6), 2048,
 toUInt64(if(number%2=0, 1, if(k%10 IN (2,7), 1.5, 0.05)) * W[k%10+1] * exp(4*(cityHash64(k,3)%1000)/1000)), 5
FROM (SELECT number, intDiv(number,2) AS k, cityHash64(k,1) AS h, 1 + (h % 3 = 0 ? k%10 : (k%10*2)%9) % 9 AS i, A[i] AS a, L[i] AS l, toIPv6('::ffff:'||G[k%10+1]) AS g, toIPv6('::ffff:'||toString(20+h%180)||'.'||toString(h%250)||'.7.'||toString(h%9+1)) AS z, 20000 + h%40000 AS p FROM numbers(6000000));
INSERT INTO default.flows (TimeReceived, SamplingRate, ExporterAddress, ExporterName, SrcAddr, DstAddr, SrcAS, SrcCountry, SrcPort, DstPort, Proto, EType, Bytes, Packets)
SELECT now() - number*60, 1, toIPv6('::ffff:172.18.0.1'), 'UDM-SE', toIPv6('::ffff:92.'||toString(number%200)||'.3.4'), toIPv6('::ffff:192.168.10.236'), 100000+number%3000, 'RU', 40000+number%9000, 443, 6, 2048, 44, 1 FROM numbers(5000);
INSERT INTO default.flows (TimeReceived, SamplingRate, SrcAddr, DstAddr, SrcAS, SrcCountry, SrcPort, DstPort, Proto, EType, Bytes, Packets) SELECT now()-number*20, 1, toIPv6('::ffff:35.1.1.1'), toIPv6('::ffff:192.168.10.20'), 32590, 'DE', 443, 50000+number%7, 6, 2048, 80000000, 9 FROM numbers(200);
INSERT INTO default.flows (TimeReceived, SamplingRate, SrcAddr, DstAddr, DstAS, DstCountry, SrcPort, DstPort, Proto, EType, Bytes, Packets) SELECT now()-86400*(number%20)-intDiv(number,20)*600-25200, 1, toIPv6('::ffff:192.168.10.223'), toIPv6('::ffff:100.90.7.7'), 3320, 'DE', 41641, 34567, 17, 2048, 2000000000, 9 FROM numbers(240);
INSERT INTO default.flows (TimeReceived, SamplingRate, SrcAddr, DstAddr, DstAS, DstCountry, SrcPort, DstPort, Proto, EType, Bytes, Packets) SELECT now()-32400-number*300, 1, toIPv6('::ffff:192.168.10.223'), toIPv6('::ffff:203.0.113.25'), 3320, 'DE', 5001, 51000+number, 6, 2048, 90000000, 9 FROM numbers(6);
SELECT count(), min(TimeReceived), max(TimeReceived) FROM default.flows;
