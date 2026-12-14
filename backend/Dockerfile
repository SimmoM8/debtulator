FROM eclipse-temurin:21-jdk AS build
WORKDIR /build
COPY .mvn .mvn
COPY mvnw pom.xml ./
COPY src/main src/main
RUN sh mvnw -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /build/target/*.jar app.jar
ENV SPRING_FLYWAY_ENABLED=false SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE=4 SPRING_DATASOURCE_HIKARI_MINIMUMIDLE=0
USER 10001
ENTRYPOINT ["java", "-Xmx220m", "-XX:ActiveProcessorCount=1", "-jar", "app.jar"]
